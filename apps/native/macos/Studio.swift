import AppKit
import SwiftUI

struct StudioView: View {
  @ObservedObject var model: Workspace
  @State var portField = ""
  @State var settings = false
  @FocusState private var focused: Bool
  var body: some View {
    HStack(spacing: 0) {
      VStack(alignment: .leading, spacing: 14) {
        HStack(spacing: 9) {
          Image(systemName: "square.stack.3d.up.fill").font(.system(size: 21)).foregroundStyle(
            Color.accentColor)
          Text("Cordis Studio").font(.system(size: 17, weight: .semibold))
        }.padding(.top, 15)
        Button {
          model.select("")
          focused = true
        } label: {
          Label("新会话", systemImage: "square.and.pencil").frame(maxWidth: .infinity)
        }
        .keyboardShortcut("n").controlSize(.large)
        ScrollView {
          VStack(alignment: .leading, spacing: 5) {
            section("组合工作台")
            ForEach(model.layouts.indices, id: \.self) { i in
              let item = model.layouts[i]
              row(item.string("title"), "rectangle.3.group", item.string("id") == model.layout) {
                model.showLayout(item.string("id"))
              }
            }
            if model.layouts.isEmpty {
              Text("暂无已保存的组合").font(.callout).foregroundStyle(.secondary).padding(6)
            }
            section("会话记录")
            ForEach(model.sessions.indices.reversed(), id: \.self) { i in
              let item = model.sessions[i]
              row(
                item.string("title"),
                item["running"] as? Bool == true ? "ellipsis.circle" : "bubble.left",
                model.layout.isEmpty && model.thread == item.string("sessionId")
              ) { model.select(item.string("sessionId")) }
            }
          }
        }
        Divider()
        HStack {
          Circle().fill(model.connected ? Color.green : .orange).frame(width: 8, height: 8)
          Text(model.status).font(.caption)
          Spacer()
          Button {
            portField = String(model.port)
            settings = true
          } label: {
            Image(systemName: "gearshape")
          }.buttonStyle(.plain).accessibilityLabel("连接设置")
            .popover(isPresented: $settings) {
              VStack(alignment: .leading) {
                Text("本机 DSH 端口").bold()
                TextField("端口", text: $portField)
                Button("连接") {
                  if let number = Int(portField) {
                    model.reconnect(number)
                    settings = false
                  }
                }
              }.padding(18).frame(width: 210)
            }
        }.padding(.bottom, 8)
      }.padding(.horizontal, 16).frame(width: 245).background(
        Color(nsColor: .windowBackgroundColor))
      Divider()
      VStack(spacing: 0) {
        HStack {
          Text(
            model.layout.isEmpty
              ? model.title
              : model.layouts.first { $0.string("id") == model.layout }?.string("title") ?? "组合工作台"
          )
          .font(.headline).lineLimit(1)
          Spacer()
          if !model.layout.isEmpty {
            Text("只读").font(.caption).foregroundStyle(.secondary)
          } else if !model.thread.isEmpty {
            Text(model.detail.string("model")).font(.caption).foregroundStyle(.secondary)
          }
        }.padding(.horizontal, 24).frame(height: 54)
        Divider()
        if !model.layout.isEmpty {
          Board(model: model)
        } else {
          if model.messages.isEmpty && model.pending.isEmpty {
            Spacer()
            Label("探索未至之境", systemImage: "sparkles").font(.system(size: 26, weight: .medium))
              .padding(.bottom, 24)
          } else {
            ScrollViewReader { proxy in
              ScrollView {
                LazyVStack(alignment: .leading, spacing: 22) {
                  if model.more { Button("载入更早的消息") { model.previous() } }
                  ForEach(model.messages.indices, id: \.self) { index in
                    let msg = model.messages[index]
                    message(msg.string("content"), msg.string("role") == "user")
                  }
                  if !model.pending.isEmpty {
                    message(model.pending, true)
                    ProgressView().controlSize(.small)
                  }
                  Color.clear.frame(height: 1).id("end")
                }.padding(24)
              }.onChange(of: model.messages.count) { _, _ in proxy.scrollTo("end") }
                .onChange(of: model.pending) { _, _ in proxy.scrollTo("end") }
            }
          }
          VStack(spacing: 14) {
            TextField(
              "描述你想要构建的内容", text: Binding(get: { model.draft }, set: { model.draft = $0 }),
              axis: .vertical
            )
            .textFieldStyle(.plain).font(.system(size: 15)).lineLimit(2...7).focused($focused)
            .onSubmit { model.send() }
            HStack {
              if model.thread.isEmpty {
                if model.models.isEmpty {
                  Text("请先在 Native 的设置中添加模型").foregroundStyle(.secondary)
                } else {
                  Picker("模型", selection: $model.choice) {
                    ForEach(model.models.indices, id: \.self) { index in
                      let item = model.models[index]
                      Text(item.string("model")).tag(model.route(item))
                    }
                  }.labelsHidden().fixedSize()
                }
              }
              Spacer()
              if !model.currentTurn.isEmpty {
                Button {
                  model.stop()
                } label: {
                  Image(systemName: "stop.fill")
                }.accessibilityLabel("停止生成").help("停止生成")
              } else {
                Button {
                  model.send()
                } label: {
                  Image(systemName: "arrow.up").frame(width: 20, height: 20)
                }
                .accessibilityLabel("发送消息")
                .keyboardShortcut(.return, modifiers: [.command]).buttonStyle(.borderedProminent)
                .disabled(
                  !model.connected || model.sending
                    || model.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
              }
            }
          }.padding(18).frame(maxWidth: 730)
            .background(
              Color(nsColor: .controlBackgroundColor), in: RoundedRectangle(cornerRadius: 22)
            )
            .shadow(color: .black.opacity(0.07), radius: 12, y: 3)
            .overlay(RoundedRectangle(cornerRadius: 22).stroke(.quaternary))
            .padding(.horizontal, 28).padding(.bottom, 24)
          if model.messages.isEmpty && model.pending.isEmpty { Spacer() }
        }
        if !model.problem.isEmpty { Text(model.problem).foregroundStyle(.orange).padding(8) }
      }.frame(maxWidth: .infinity, maxHeight: .infinity).background(
        Color(nsColor: .textBackgroundColor))
    }.frame(minWidth: 870, minHeight: 590)
  }
  func section(_ title: String) -> some View {
    Text(title).font(.caption).foregroundStyle(.secondary).padding(.top, 14).padding(.bottom, 4)
  }
  func row(_ title: String, _ icon: String, _ active: Bool, action: @escaping () -> Void)
    -> some View
  {
    Button(action: action) {
      Label(title, systemImage: icon).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
        .padding(9).background(
          active ? Color.accentColor.opacity(0.13) : .clear, in: RoundedRectangle(cornerRadius: 9)
        )
        .foregroundStyle(active ? Color.accentColor : .primary).contentShape(Rectangle())
    }.buttonStyle(.plain)
  }
  func message(_ text: String, _ user: Bool) -> some View {
    Text(text).textSelection(.enabled).font(.system(size: 15)).lineSpacing(5)
      .padding(user ? 14 : 0).background(
        user ? Color.accentColor.opacity(0.1) : .clear, in: RoundedRectangle(cornerRadius: 14)
      )
      .frame(maxWidth: .infinity, alignment: user ? .trailing : .leading)
  }
}

@MainActor final class Delegate: NSObject, NSApplicationDelegate {
  var window: NSWindow!
  var model: Workspace!
  func applicationDidFinishLaunching(_ notification: Notification) {
    let args = CommandLine.arguments
    let requested = args.firstIndex(of: "--port").flatMap {
      args.indices.contains($0 + 1) ? Int(args[$0 + 1]) : nil
    }
    let fallback = UserDefaults.standard.integer(forKey: "NativePort")
    let drafts =
      args.contains("--keep-drafts")
      ? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(
        "Library/Application Support/Cordis Studio/Drafts")
      : nil
    model = Workspace(port: requested ?? (fallback == 0 ? 5180 : fallback), draftDirectory: drafts)
    if requested != nil && !args.contains("--verify") {
      UserDefaults.standard.set(model.port, forKey: "NativePort")
    }
    let view = NSHostingView(rootView: StudioView(model: model))
    window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1100, height: 720),
      styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false
    )
    window.title = "Cordis Studio"
    window.contentView = view
    window.setContentSize(NSSize(width: 1100, height: 720))
    window.center()
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    if let at = args.firstIndex(of: "--layout"), args.indices.contains(at + 1),
      UUID(uuidString: args[at + 1]) != nil
    {
      model.showLayout(args[at + 1])
    }
    model.start()
    if args.contains("--verify") { Task { await verify(args) } }
  }
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
  func applicationWillTerminate(_ notification: Notification) { model.disconnect() }
  func verify(_ args: [String]) async {
    do {
      try await verifyClient(model, window, args)
      print("OK Swift client connected, observed and evaluated the linked workspace")
      NSApp.terminate(nil)
    } catch {
      print("Native verification failed: \(error), state \(model.status), \(model.problem)")
      exit(1)
    }
  }
}

@main struct Studio {
  @MainActor static func main() {
    let app = NSApplication.shared
    let delegate = Delegate()
    app.setActivationPolicy(.regular)
    app.delegate = delegate
    withExtendedLifetime(delegate) { app.run() }
  }
}
