import SwiftUI

extension Dictionary where Key == String, Value == Any {
  func string(_ key: String) -> String { self[key] as? String ?? "" }
  func object(_ key: String) -> Object { self[key] as? Object ?? [:] }
  func rows(_ key: String) -> [Object] { self[key] as? [Object] ?? [] }
}
struct Card: Identifiable {
  let id: String
  let node: Object
  let tasks: [Object]
  let projects: [Object]
  let selected: Object?
  let blocked: Bool
}

@MainActor final class Workspace: ObservableObject {
  @Published var connected = false
  @Published var status = "正在连接"
  @Published var problem = ""
  @Published var port: Int
  private let draftDirectory: URL?
  @Published var drafts: [String: String] = [:] {
    didSet {
      guard !resettingPort, let folder = draftDirectory else { return }
      for id in Set(oldValue.keys).union(drafts.keys) where drafts[id] != oldValue[id] {
        guard let url = draftURL(id) else { continue }
        do {
          if let text = drafts[id], !text.isEmpty {
            try FileManager.default.createDirectory(
              at: folder, withIntermediateDirectories: true,
              attributes: [.posixPermissions: 0o700])
            let file = try FileManager.default.attributesOfItem(atPath: folder.path)
            guard file[.type] as? FileAttributeType == .typeDirectory,
              (file[.ownerAccountID] as? NSNumber)?.uint32Value == getuid(),
              let mode = file[.posixPermissions] as? NSNumber, mode.intValue & 0o077 == 0
            else { throw ClientFailure.refused }
            try Data(text.utf8).write(to: url, options: .atomic)
            try FileManager.default.setAttributes(
              [.posixPermissions: 0o600], ofItemAtPath: url.path)
          } else if FileManager.default.fileExists(atPath: url.path) {
            try FileManager.default.removeItem(at: url)
          }
        } catch { problem = "草稿无法保存到本机，请保留当前输入。" }
      }
    }
  }
  private func draftURL(_ id: String) -> URL? {
    guard id.hasPrefix("native-"), let uuid = UUID(uuidString: String(id.dropFirst(7))) else {
      return nil
    }
    return draftDirectory?.appendingPathComponent(String(port) + "-" + uuid.uuidString + ".txt")
  }
  private func loadDraft(_ id: String) {
    guard drafts[id] == nil, let url = draftURL(id),
      let info = try? FileManager.default.attributesOfItem(atPath: url.path),
      info[.type] as? FileAttributeType == .typeRegular,
      (info[.ownerAccountID] as? NSNumber)?.uint32Value == getuid(),
      let mode = info[.posixPermissions] as? NSNumber, mode.intValue & 0o077 == 0,
      let text = try? String(contentsOf: url, encoding: .utf8)
    else { return }
    drafts[id] = text
  }
  @Published var choice = ""
  @Published var thread = ""
  @Published var layout = ""
  @Published var picks: [String: String] = [:]
  @Published var sending = false
  @Published private(set) var plan: [Object] = []
  @Published private var values: [String: Any] = [:]
  private var api: Connection?
  private var connectionTask: Task<Void, Never>?
  private var watches: [String: (ref: String, subscription: String, seq: Int)] = [:]
  private var early: [String: [Object]] = [:]
  private var syncing = false, dirty = false
  private var planKey = ""
  private var older: [Object] = []
  private var offset: Int?
  private var generation = 0
  private var viewEpoch = 0
  private var reconnectID = 0
  private var resettingPort = false
  func taskFeed(_ ref: String) -> Object? { values["tasks/" + ref] as? Object }
  var entries: [Object] { (values["catalog"] as? Object)?.rows("entries") ?? [] }
  var models: [Object] { (values["settings.models"] as? Object)?.rows("entries") ?? [] }
  var sessions: [Object] { values["conversation.list"] as? [Object] ?? [] }
  var layouts: [Object] { (values["task-layout.list"] as? Object)?.rows("layouts").filter { $0["owner"] == nil } ?? [] }
  var history: Object { values["conversation.history"] as? Object ?? [:] }
  var messages: [Object] { older + history.rows("messages") }
  var more: Bool { (offset ?? (history["from"] as? Int ?? 0)) > 0 }
  var detail: Object { values["conversation.detail"] as? Object ?? [:] }
  var currentTurn: String { detail.string("turn") }
  var pending: String { history.string("pending") }
  var title: String {
    sessions.first { $0.string("sessionId") == thread }?.string("title") ?? "新会话"
  }
  var draft: String {
    get { drafts[thread] ?? "" }
    set { drafts[thread] = newValue }
  }
  init(port: Int, draftDirectory: URL? = nil) {
    self.port = port
    self.draftDirectory = draftDirectory
  }

  func start() {
    connectionTask?.cancel()
    api?.close()
    reconnectID += 1
    let token = reconnectID
    connectionTask = Task {
      var delay: UInt64 = 1
      while !Task.isCancelled && token == reconnectID {
        let channel = Connection()
        api = channel
        channel.event = { [weak self] frame in self?.receive(frame) }
        do {
          try await channel.open(port: port)
          guard token == reconnectID else {
            channel.close()
            return
          }
          status = "已连接"
          connected = true
          delay = 1
          schedule()
          try await channel.listen()
        } catch {
          guard token == reconnectID else {
            channel.close()
            return
          }
          status = (error as? ClientFailure) == .credential ? "等待本机宿主" : "连接中断，正在重连"
        }
        channel.close()
        generation += 1
        connected = false
        api = nil
        watches.removeAll()
        early.removeAll()
        values.removeAll()
        plan = []
        planKey = ""
        picks.removeAll()
        older = []
        offset = nil
        syncing = false
        dirty = false
        try? await Task.sleep(nanoseconds: delay * 1_000_000_000)
        delay = min(10, delay * 2)
      }
    }
  }

  func disconnect() {
    connectionTask?.cancel()
    api?.close()
  }
  func reconnect(_ number: Int) {
    guard (1...65535).contains(number) else { return }
    if number != port {
      thread = ""
      layout = ""
      choice = ""
      resettingPort = true
      drafts.removeAll()
      resettingPort = false
    }
    port = number
    UserDefaults.standard.set(port, forKey: "NativePort")
    api?.close()
  }
  private func receive(_ frame: Object) {
    let sub = frame.string("subscription")
    guard let (key, watch) = watches.first(where: { $0.value.subscription == sub }) else {
      if syncing && early.count < 64 && (early[sub]?.count ?? 0) < 16 {
        early[sub, default: []].append(frame)
      }
      return
    }
    if frame.string("type") == "end" || frame["seq"] as? Int != watch.seq + 1 {
      if key == "catalog" {
        api?.close()
        return
      }
      watches[key] = nil
      values[key] = nil
      if key == "conversation.history" {
        older = []
        offset = nil
      }
      picks.removeAll()
      if frame.string("type") != "end" { api?.close() }
      return
    }
    watches[key]?.seq += 1
    if key == "conversation.history", offset != nil, let next = frame["value"] as? Object {
      let delta = (next["from"] as? Int ?? 0) - (history["from"] as? Int ?? 0)
      if delta >= 0 && delta <= history.rows("messages").count {
        older += history.rows("messages").prefix(delta)
      } else {
        older = []
        offset = nil
      }
    }
    values[key] = frame["value"]
    if key == "settings.models" { schedule() }
    if key == "catalog" || key == "task-layout.list" {
      planKey = ""
      plan = []
      schedule()
    }
    if key == "conversation.list" && !thread.isEmpty
      && !sessions.contains(where: { $0.string("sessionId") == thread })
    {
      select("")
    }
  }

  private func entry(_ id: String, _ session: String = "") -> Object? {
    entries.first {
      $0.string("id") == id && $0["version"] as? Int == 1 && $0.string("sessionId") == session
    }
  }
  private func schedule() {
    dirty = true
    if syncing || !connected { return }
    syncing = true
    let revision = generation
    Task {
      defer {
        if generation == revision {
          syncing = false
          early.removeAll()
        }
      }
      while dirty && revision == generation {
        dirty = false
        do { try await synchronize(revision) } catch {
          if revision == generation && !dirty { problem = "暂时无法同步，请检查连接。" }
        }
      }
    }
  }
  private func observe(_ key: String, _ ref: String, _ revision: Int) async throws {
    guard let api = api else { throw ClientFailure.disconnected }
    guard generation == revision else { return }
    if watches[key]?.ref == ref && values[key] != nil { return }
    if let old = watches.removeValue(forKey: key) {
      values[key] = nil
      _ = try? await api.call("unobserve", ["subscription": old.subscription])
    }
    guard !ref.isEmpty, revision == generation else { return }
    let epoch = viewEpoch
    guard let initial = try await api.call("observe", ["ref": ref]) as? Object,
      revision == generation
    else { throw ClientFailure.unavailable }
    let sub = initial.string("subscription")
    if epoch != viewEpoch && key != "catalog" {
      _ = try? await api.call("unobserve", ["subscription": sub])
      dirty = true
      return
    }
    watches[key] = (ref, sub, 0)
    values[key] = initial["value"]
    for frame in early.removeValue(forKey: sub) ?? [] { receive(frame) }
  }
  private func synchronize(_ revision: Int) async throws {
    try await observe("catalog", "catalog", revision)
    for id in ["settings.models", "conversation.list", "task-layout.list"] {
      try await observe(id, entry(id)?.string("ref") ?? "", revision)
    }
    guard revision == generation else { return }
    if !thread.isEmpty && !sessions.contains(where: { $0.string("sessionId") == thread }) {
      select("")
      return
    }
    if !layout.isEmpty && !layouts.contains(where: { $0.string("id") == layout }) {
      select(thread)
      return
    }
    if !models.contains(where: { route($0) == choice }) {
      let selected = (values["settings.models"] as? Object)?.object("selected") ?? [:]
      choice = models.isEmpty ? "" : route(selected.isEmpty ? models[0] : selected)
    }
    for id in ["conversation.detail", "conversation.history"] {
      try await observe(id, thread.isEmpty ? "" : entry(id, thread)?.string("ref") ?? "", revision)
    }
    if !layout.isEmpty, let doc = values["task-layout.list"] as? Object,
      let number = doc["revision"] as? Int
    {
      let key = layout + "@" + String(number)
      if key != planKey {
        let requested = layout
        let state = try await invoke("task-layout.plan", ["id": requested, "revision": number])
        guard generation == revision && requested == layout && !dirty else { return }
        planKey = key
        plan = state.rows("order")
      }
    }
    let wanted = entries.filter { entry in
      plan.contains { matchesSource(entry, $0) }
    }.map { $0.string("ref") }.sorted()
    let active = Set(wanted.map { "tasks/" + $0 })
    for key in Array(watches.keys) where key.hasPrefix("tasks/") && !active.contains(key) {
      try await observe(key, "", revision)
    }
    for ref in wanted {
      guard !dirty && generation == revision else { return }
      try await observe("tasks/" + ref, ref, revision)
    }
  }
  private func invoke(_ id: String, _ input: Object, _ sid: String = "") async throws -> Object {
    guard let api = api, let ref = entry(id, sid)?.string("ref") else {
      throw ClientFailure.unavailable
    }
    let result = try await api.call("invoke", ["ref": ref, "input": input])
    guard self.api === api else { throw ClientFailure.disconnected }
    return result as? Object ?? [:]
  }
  func select(_ sid: String) {
    viewEpoch += 1
    layout = ""
    plan = []
    planKey = ""
    picks.removeAll()
    problem = ""
    if thread != sid {
      older = []
      offset = nil
      values["conversation.history"] = nil
      values["conversation.detail"] = nil
    }
    thread = sid
    loadDraft(sid)
    schedule()
  }
  func showLayout(_ id: String) {
    viewEpoch += 1
    plan = []
    planKey = ""
    picks.removeAll()
    problem = ""
    layout = id
    schedule()
  }
  func route(_ model: Object) -> String { model.string("provider") + "/" + model.string("model") }
  func send() {
    let text = draft
    guard !sending, connected, currentTurn.isEmpty,
      !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    else { return }
    var sid = thread
    let epoch = viewEpoch
    sending = true
    problem = ""
    Task {
      defer { sending = false }
      do {
        if sid.isEmpty {
          guard let selected = models.first(where: { route($0) == choice }) else {
            problem = "请先在 Native 设置中添加模型。"
            return
          }
          let result = try await invoke(
            "conversation.create",
            ["route": ["provider": selected.string("provider"), "model": selected.string("model")]])
          guard epoch == viewEpoch, !result.string("sessionId").isEmpty else { return }
          sid = result.string("sessionId")
          select(sid)
          if drafts[""] == text {
            drafts[""] = nil
            drafts[sid] = text
          }
          if entry("conversation.send", sid) == nil { throw ClientFailure.unavailable }
        }
        _ = try await invoke("conversation.send", ["content": text], sid)
        if drafts[sid] == text { drafts[sid] = nil }
      } catch ClientFailure.cancelled {
        if thread == sid { problem = "已停止生成，草稿已保留。" }
      } catch {
        if thread == sid { problem = "发送未确认，请核对历史后再试。" }
      }
    }
  }
  func stop() {
    let turn = currentTurn
    let sid = thread
    guard !turn.isEmpty else { return }
    Task {
      do { _ = try await invoke("conversation.stop", ["turn": turn], sid) } catch {
        problem = "该轮已结束或无法取消。"
      }
    }
  }
  func previous() {
    let cursor = offset ?? (history["from"] as? Int ?? 0)
    let sid = thread
    guard cursor > 0 else { return }
    Task {
      do {
        let page = try await invoke("conversation.older", ["before": cursor], sid)
        if thread == sid && (offset ?? history["from"] as? Int) == cursor {
          offset = page["from"] as? Int
          older = page.rows("messages") + older
        }
      } catch { problem = "无法读取更早的消息。" }
    }
  }
}
