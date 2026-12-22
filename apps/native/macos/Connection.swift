import Foundation

typealias Object = [String: Any]
enum ClientFailure: Error {
  case disconnected, unavailable, refused, timeout, credential, cancelled
}

/// Every channel belongs to one connection generation. Never replay a submitted write.
@MainActor
final class Connection: NSObject, URLSessionTaskDelegate {
  private var socket: URLSessionWebSocketTask?
  private var serial = 0
  private var pending: [Int: CheckedContinuation<Object, Error>] = [:]
  private var timers: [Int: Task<Void, Never>] = [:]
  private var sendTail: Task<Void, Never>?
  private lazy var session = URLSession(
    configuration: .ephemeral, delegate: self, delegateQueue: nil)
  var event: ((Object) -> Void)?

  nonisolated func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }

  private func read(_ ws: URLSessionWebSocketTask) async throws -> Object {
    let data: Data
    switch try await ws.receive() {
    case .data(let frame): data = frame
    case .string(let text): data = Data(text.utf8)
    @unknown default: throw ClientFailure.disconnected
    }
    guard let result = try JSONSerialization.jsonObject(with: data) as? Object else {
      throw ClientFailure.disconnected
    }
    return result
  }

  static func accepts(_ reply: Object, requiring: [String]) -> Bool {
    guard reply.string("type") == "ready", reply["protocol"] as? Int == 1,
      reply.string("role") == "desktop"
    else { return false }
    let selected = reply["features"] as? [String] ?? []
    return requiring.allSatisfy { selected.contains($0) }
  }

  func open(port: Int, requiring: [String] = []) async throws {
    guard (1...65535).contains(port) else { throw ClientFailure.credential }
    let file = FileManager.default.homeDirectoryForCurrentUser
      .appendingPathComponent(".cache/cordis-ui-native/semantic-\(port)-desktop")
    guard let attrs = try? FileManager.default.attributesOfItem(atPath: file.path),
      attrs[.type] as? FileAttributeType == .typeRegular,
      (attrs[.ownerAccountID] as? NSNumber)?.uint32Value == getuid(),
      let mode = attrs[.posixPermissions] as? NSNumber, mode.intValue & 0o077 == 0,
      let token = try? String(contentsOf: file, encoding: .utf8).trimmingCharacters(
        in: .whitespacesAndNewlines),
      UUID(uuidString: token) != nil
    else { throw ClientFailure.credential }
    let ws = session.webSocketTask(with: URL(string: "ws://localhost:\(port)/semantic/v1")!)
    ws.maximumMessageSize = 1_048_576
    socket = ws
    ws.resume()
    var offer: Object = ["op": "hello", "token": token]
    if !requiring.isEmpty {
      offer["versions"] = [1]
      offer["features"] = requiring
    }
    let hello = try JSONSerialization.data(withJSONObject: offer)
    try await ws.send(.string(String(decoding: hello, as: UTF8.self)))
    let reply = try await read(ws)
    guard Self.accepts(reply, requiring: requiring) else { throw ClientFailure.refused }
  }

  func listen() async throws {
    guard let ws = socket else { throw ClientFailure.disconnected }
    while !Task.isCancelled {
      let frame = try await read(ws)
      if frame["type"] as? String == "result", let id = frame["requestId"] as? Int {
        timers.removeValue(forKey: id)?.cancel()
        if let waiter = pending.removeValue(forKey: id) {
          if frame["ok"] as? Bool == true {
            waiter.resume(returning: frame)
          } else {
            let cancelled = frame["error"] as? String == "cancelled"
            waiter.resume(throwing: cancelled ? ClientFailure.cancelled : ClientFailure.unavailable)
          }
        }
      } else {
        event?(frame)
      }
    }
  }

  func call(_ op: String, _ args: Object = [:]) async throws -> Any {
    guard let ws = socket, pending.count < 30 else { throw ClientFailure.disconnected }
    serial += 1
    let id = serial
    var payload = args
    payload["op"] = op
    payload["requestId"] = id
    let json = try JSONSerialization.data(withJSONObject: payload)
    guard json.count <= 65536 else { throw ClientFailure.refused }
    let message = String(decoding: json, as: UTF8.self)
    let result: Object = try await withCheckedThrowingContinuation { continuation in
      pending[id] = continuation
      timers[id] = Task { [weak self] in
        do {
          try await Task.sleep(nanoseconds: op == "invoke" ? 180_000_000_000 : 15_000_000_000)
        } catch { return }
        self?.pending.removeValue(forKey: id)?.resume(throwing: ClientFailure.timeout)
        self?.timers[id] = nil
        self?.close()
      }
      let prior = sendTail
      sendTail = Task { [weak self] in
        await prior?.value
        guard self?.socket === ws, self?.pending[id] != nil else { return }
        do { try await ws.send(.string(message)) } catch { self?.close() }
      }
    }
    return result["data"] ?? NSNull()
  }

  func close() {
    socket?.cancel(with: .goingAway, reason: nil)
    socket = nil
    session.invalidateAndCancel()
    sendTail?.cancel()
    sendTail = nil
    for timer in timers.values { timer.cancel() }
    timers.removeAll()
    let waits = pending
    pending.removeAll()
    for waiter in waits.values { waiter.resume(throwing: ClientFailure.disconnected) }
    event = nil
  }
}
