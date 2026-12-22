import Combine
import Foundation

@main struct DemandCheck {
  @MainActor static func main() async throws {
    let args = CommandLine.arguments
    guard args.count == 3, let port = Int(args[1]) else { throw ClientFailure.unavailable }
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: folder) }
    let sid = "native-" + UUID().uuidString
    let writer = Workspace(port: port, draftDirectory: folder)
    writer.select(sid)
    writer.draft = UUID().uuidString
    let reader = Workspace(port: port, draftDirectory: folder)
    reader.select(sid)
    guard writer.draft == reader.draft else { throw ClientFailure.unavailable }
    reader.select("native-" + UUID().uuidString)
    guard reader.draft.isEmpty else { throw ClientFailure.refused }
    writer.draft = ""
    reader.select(sid)
    let clean = Workspace(port: port, draftDirectory: folder)
    clean.select(sid)
    guard clean.draft.isEmpty else { throw ClientFailure.refused }
    print("OK private draft restore, isolation and removal")
    let probe = Connection()
    try await probe.open(port: port, requiring: ["snapshot.v1", "plan.v1"])
    probe.close()
    let model = Workspace(port: port)
    let (events, continuation) = AsyncStream<Void>.makeStream(bufferingPolicy: .bufferingNewest(1))
    let observer = model.objectWillChange.sink { continuation.yield(()) }
    let deadline = Task {
      try await Task.sleep(for: .seconds(20))
      continuation.finish()
    }
    defer {
      deadline.cancel()
      observer.cancel()
      model.disconnect()
    }
    model.start()
    var stage = 0
    for await _ in events {
      await Task.yield()
      guard model.problem.isEmpty else { throw ClientFailure.unavailable }
      let feeds = model.entries.filter { model.taskFeed($0.string("ref")) != nil }
      if stage == 0 && model.layouts.contains(where: { $0.string("id") == args[2] }) {
        guard feeds.isEmpty else { throw ClientFailure.unavailable }
        stage = 1
        model.showLayout(args[2])
      } else if stage == 1 && model.cards.count == 2
        && model.cards.allSatisfy({ !$0.tasks.isEmpty })
      {
        guard feeds.count == 2, model.cards.map({ $0.tasks.count }) == [1, 1],
          model.cards.map({ $0.tasks[0].string("title") }) == ["item-92", "item-97"]
        else { throw ClientFailure.unavailable }
        stage = 2
        model.select("")
      } else if stage == 2 && feeds.isEmpty {
        print("OK Swift demand 0 -> 2 -> 0 from 100 sources, two scoped occurrences")
        return
      }
    }
    throw ClientFailure.timeout
  }
}
