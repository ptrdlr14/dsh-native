use crossterm::{
    event::{self, Event, KeyCode, KeyEventKind},
    execute,
    terminal::*,
};
use ratatui::{prelude::*, widgets::*};
use serde_json::{json, Value};
use std::{
    env, fs,
    io::{self, Read},
    net::TcpStream,
    path::PathBuf,
    time::Duration,
};
use tungstenite::{client, Error, Message, WebSocket};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
type Socket = WebSocket<TcpStream>;

fn token(port: u16) -> Result<String> {
    let dir = env::var_os("CORDIS_CREDENTIAL_DIR")
        .map(PathBuf::from)
        .or_else(|| env::var_os("HOME").map(|h| PathBuf::from(h).join(".cache/cordis-ui-native")))
        .ok_or("missing home")?;
    let path = dir.join(format!("semantic-{port}-reader"));
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = options.open(path)?;
    let meta = file.metadata()?;
    if !meta.is_file() || meta.len() != 36 {
        return Err("invalid credential".into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if meta.mode() & 0o077 != 0 || meta.uid() != unsafe { libc::geteuid() } {
            return Err("unsafe credential".into());
        }
    }
    let mut key = String::new();
    file.take(37).read_to_string(&mut key)?;
    if key.len() != 36 || !key.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') {
        return Err("invalid credential".into());
    }
    Ok(key)
}

fn send(ws: &mut Socket, msg: Value) -> Result<()> {
    ws.send(Message::Text(msg.to_string().into()))?;
    Ok(())
}
fn receive(ws: &mut Socket) -> Result<Option<Value>> {
    match ws.read() {
        Ok(Message::Text(data)) if data.len() <= 1_048_576 => {
            Ok(Some(serde_json::from_str(&data)?))
        }
        Ok(Message::Ping(_) | Message::Pong(_)) => Ok(None),
        Err(Error::Io(e))
            if matches!(
                e.kind(),
                io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut
            ) =>
        {
            Ok(None)
        }
        _ => Err("connection closed".into()),
    }
}
fn connect(port: u16) -> Result<Socket> {
    let token = token(port)?;
    let tcp =
        TcpStream::connect(("::1", port)).or_else(|_| TcpStream::connect(("127.0.0.1", port)))?;
    tcp.set_read_timeout(Some(Duration::from_secs(6)))?;
    tcp.set_write_timeout(Some(Duration::from_secs(5)))?;
    let (mut ws, _) = client(format!("ws://localhost:{port}/semantic/v1"), tcp)?;
    send(
        &mut ws,
        json!({"op":"hello","versions":[1],"features":["snapshot.v1","catalog.v1"],"token":token}),
    )?;
    let ready = receive(&mut ws)?.ok_or("no handshake")?;
    if ready["type"] != "ready"
        || ready["protocol"] != 1
        || ready["role"] != "reader"
        || !ready["features"]
            .as_array()
            .is_some_and(|features| features.contains(&json!("snapshot.v1")))
    {
        return Err("incompatible server".into());
    }
    ws.get_mut()
        .set_read_timeout(Some(Duration::from_millis(80)))?;
    Ok(ws)
}

#[derive(Default)]
struct Cursor {
    id: String,
    seq: u64,
}
impl Cursor {
    fn start(&mut self, data: &Value) -> Result<()> {
        if data["seq"] != 0 {
            return Err("invalid baseline".into());
        }
        self.id = data["subscription"]
            .as_str()
            .ok_or("missing subscription")?
            .to_owned();
        self.seq = 0;
        Ok(())
    }
    fn update(&mut self, msg: &Value) -> Result<bool> {
        if self.id.is_empty() || msg["subscription"] != self.id {
            return Ok(false);
        }
        if msg["type"] != "update" || msg["seq"].as_u64() != self.seq.checked_add(1) {
            return Err("lost cursor".into());
        }
        self.seq += 1;
        Ok(true)
    }
}

#[derive(Default)]
struct Board {
    next: u64,
    directory: Cursor,
    feed: Cursor,
    pending: Option<u64>,
    started: Option<std::time::Instant>,
    title_field: String,
    entries: Vec<Value>,
    selected: usize,
    offset: usize,
    items: Vec<Value>,
    ready: bool,
}
fn label(value: &Value) -> String {
    value
        .as_str()
        .unwrap_or_default()
        .chars()
        .filter(|c| !c.is_control())
        .take(180)
        .collect()
}
impl Board {
    fn request(&mut self, ws: &mut Socket, mut body: Value) -> Result<u64> {
        self.next += 1;
        body["requestId"] = json!(self.next);
        send(ws, body)?;
        Ok(self.next)
    }
    fn select(&mut self, ws: &mut Socket, index: usize) -> Result<()> {
        if self.pending.is_some() {
            return Ok(());
        }
        self.selected = index;
        self.items.clear();
        self.ready = false;
        self.offset = 0;
        if !self.feed.id.is_empty() {
            self.request(ws, json!({"op":"unobserve","subscription":self.feed.id}))?;
            self.feed = Cursor::default();
        }
        if let Some(e) = self.entries.get(index) {
            self.title_field.clear();
            self.pending = Some(self.request(ws, json!({"op":"describe","ref":e["ref"]}))?);
            self.started = Some(std::time::Instant::now());
        } else {
            self.ready = true;
        }
        Ok(())
    }
    fn handle(&mut self, ws: &mut Socket, msg: &Value) -> Result<()> {
        if msg["type"] == "result" {
            if msg["requestId"] == 1 {
                self.directory.start(&msg["data"])?;
                self.entries = msg["data"]["value"]["entries"]
                    .as_array()
                    .ok_or("missing catalog")?
                    .clone();
                if self.entries.iter().any(|e| {
                    e["kind"] != "resource"
                        || !e["implements"]
                            .as_array()
                            .is_some_and(|t| t.contains(&json!("tasks.v1")))
                }) {
                    return Err("unexpected capability".into());
                }
                self.select(ws, 0)?;
            } else if self.pending.is_some() && msg["requestId"].as_u64() == self.pending {
                if self.title_field.is_empty() {
                    self.title_field = msg["data"]["contract"]["tasks"]["titleField"]
                        .as_str()
                        .filter(|key| !key.is_empty())
                        .ok_or("missing title field")?
                        .to_owned();
                    self.pending = Some(self.request(
                        ws,
                        json!({"op":"observe","ref":self.entries[self.selected]["ref"]}),
                    )?);
                    return Ok(());
                }
                self.pending = None;
                self.started = None;
                self.feed.start(&msg["data"])?;
                self.apply(&msg["data"]["value"])?;
            }
        } else if self.directory.update(msg)? {
            // Replace the whole generation. Drop all old refs and pending calls.
            return Err("catalog changed".into());
        } else if self.feed.update(msg)? {
            self.apply(&msg["value"])?;
        }
        Ok(())
    }
    fn apply(&mut self, value: &Value) -> Result<()> {
        self.items = value["items"].as_array().ok_or("invalid snapshot")?.clone();
        self.offset = self.offset.min(self.items.len().saturating_sub(1));
        self.ready = true;
        Ok(())
    }
    fn draw(&self, frame: &mut Frame) {
        let title = self
            .entries
            .get(self.selected)
            .map(|e| label(&e["title"]))
            .unwrap_or_else(|| "暂无来源".into());
        let rows: Vec<ListItem> = self
            .items
            .iter()
            .map(|row| {
                let (mark, color) = match row["status"].as_str() {
                    Some("completed") => ("✓", Color::Green),
                    Some("in_progress") => ("●", Color::Cyan),
                    _ => ("○", Color::Gray),
                };
                ListItem::new(format!(
                    " {mark}  {}   {}",
                    label(&row[&self.title_field]),
                    label(&row["due"])
                ))
                .fg(color)
            })
            .collect();
        let done = self
            .items
            .iter()
            .filter(|row| row["status"] == "completed")
            .count();
        let block = Block::bordered()
            .title(format!(" Cordis · {title}   已完成 {done}/{} ", rows.len()))
            .title_bottom(" Tab 切换来源 · ↑↓ 选择 · r 刷新 · q 退出 ");
        let mut state = ListState::default().with_selected(Some(self.offset));
        frame.render_stateful_widget(
            List::new(rows)
                .block(block)
                .highlight_style(Style::new().bg(Color::DarkGray)),
            frame.area(),
            &mut state,
        );
    }
}

fn session(port: u16, mut ui: Option<&mut Terminal<CrosstermBackend<io::Stdout>>>) -> Result<bool> {
    let mut ws = connect(port)?;
    let mut board = Board::default();
    board.request(&mut ws, json!({"op":"observe","ref":"catalog"}))?;
    board.started = Some(std::time::Instant::now());
    loop {
        if let Some(msg) = receive(&mut ws)? {
            board.handle(&mut ws, &msg)?
        }
        if !board.ready
            && board
                .started
                .is_some_and(|time| time.elapsed() > Duration::from_secs(10))
        {
            return Err("snapshot timed out".into());
        }
        if let Some(terminal) = ui.as_mut() {
            terminal.draw(|frame| board.draw(frame))?;
            if event::poll(Duration::ZERO)? {
                if let Event::Key(key) = event::read()? {
                    if key.kind == KeyEventKind::Release {
                        continue;
                    }
                    match key.code {
                        KeyCode::Char('q') | KeyCode::Esc => return Ok(true),
                        KeyCode::Char('r') => return Ok(false),
                        KeyCode::Tab if !board.entries.is_empty() => {
                            board.select(&mut ws, (board.selected + 1) % board.entries.len())?
                        }
                        KeyCode::Down => {
                            board.offset =
                                (board.offset + 1).min(board.items.len().saturating_sub(1))
                        }
                        KeyCode::Up => board.offset = board.offset.saturating_sub(1),
                        _ => {}
                    }
                }
            }
        } else if board.ready {
            let mut surface = Terminal::new(ratatui::backend::TestBackend::new(80, 20))?;
            surface.draw(|frame| board.draw(frame))?;
            println!(
                "{}",
                json!({"sources":board.entries.len(),"rows":board.items.len(),"seq":board.feed.seq})
            );
            return Ok(true);
        }
    }
}
struct Restore;
impl Drop for Restore {
    fn drop(&mut self) {
        let _ = disable_raw_mode();
        let _ = execute!(io::stdout(), LeaveAlternateScreen, crossterm::cursor::Show);
    }
}
fn main() -> Result<()> {
    let port = env::var("NATIVE_PORT")
        .unwrap_or_else(|_| "5180".to_owned())
        .parse()?;
    if env::args().any(|a| a == "--check") {
        session(port, None)?;
        return Ok(());
    }
    enable_raw_mode()?;
    let _restore = Restore;
    execute!(io::stdout(), EnterAlternateScreen)?;
    let mut terminal = Terminal::new(CrosstermBackend::new(io::stdout()))?;
    loop {
        match session(port, Some(&mut terminal)) {
            Ok(true) => break,
            Ok(false) => continue,
            Err(_) => {
                terminal.draw(|f| {
                    f.render_widget(Paragraph::new("连接中断，正在重新发现 · q 退出"), f.area())
                })?;
                if event::poll(Duration::from_secs(2))?
                    && matches!(event::read()?,Event::Key(k) if k.code==KeyCode::Char('q'))
                {
                    break;
                }
            }
        }
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sequence() {
        let vectors: Value =
            serde_json::from_str(include_str!("../../semantic/protocol-v1.json")).unwrap();
        let mut cursor = Cursor::default();
        cursor.start(&vectors["sequence"][0]["data"]).unwrap();
        assert!(cursor.update(&vectors["sequence"][1]).unwrap());
        assert!(cursor.update(&vectors["sequence"][1]).is_err());
        assert!(cursor.update(&vectors["sequence"][2]).is_err());
    }
    #[test]
    fn no_control_codes() {
        assert!(!label(&json!("a\u{1b}b")).contains('\u{1b}'));
    }
}
