import AppKit
import Combine

// Explicit integration run against an isolated demo profile. Capture only the
// selected workspace. The ordinary launch path never submits a model request.
@MainActor func verifyClient(_ model: Workspace, _ window: NSWindow, _ args: [String]) async throws
{
  func wait(_ test: @escaping () -> Bool) async throws {
    if test() { return }
    let (updates, continuation) = AsyncStream<Void>.makeStream(bufferingPolicy: .bufferingNewest(1))
    let observer = model.objectWillChange.sink { continuation.yield(()) }
    defer {
      observer.cancel()
      continuation.finish()
    }
    for await _ in updates {
      await Task.yield()
      if test() { return }
    }
    throw ClientFailure.unavailable
  }
  let limit = Task {
    try await Task.sleep(for: .seconds(55))
    print(
      "Timed out: \(model.status), \(model.problem), \(model.entries.count) entries, \(model.cards.count) views"
    )
    exit(1)
  }
  defer { limit.cancel() }
  try await wait { model.connected && model.layouts.contains { $0.string("title") == "跨层项目工作台" } }
  guard
    !model.entries.contains(where: {
      ["settings.provider", "plugins.refresh", "composer.decide", "task-layout.save"].contains(
        $0.string("id"))
    })
  else { throw ClientFailure.refused }
  if args.contains("--ask") {
    try await wait { !model.models.isEmpty && !model.choice.isEmpty }
    model.draft = "Swift 客户端联调。只回答“已连接”，不要调用工具。"
    model.send()
    try await wait { !model.sending && (model.messages.count >= 2 || !model.problem.isEmpty) }
    guard model.messages.count >= 2, model.messages.last?.string("content").isEmpty == false else {
      throw ClientFailure.unavailable
    }
    print("OK independent conversation create, send and observed reply")
  }
  let id = model.layouts.first { $0.string("title") == "跨层项目工作台" }!.string("id")
  model.showLayout(id)
  try await wait { model.cards.contains { !$0.projects.isEmpty } }
  func card(_ renderer: String) -> Card? {
    model.cards.first { $0.node.string("renderer") == renderer + ".v1" }
  }
  guard let nav = card("navigator"),
    let first = nav.projects.first(where: { $0.string("title") == "移动工作台" }),
    let second = nav.projects.first(where: { $0.string("title") == "插件中心" }),
    card("kanban")?.blocked == true
  else { throw ClientFailure.unavailable }
  model.pick(nav.id, first.string("key"))
  guard let board = card("kanban"), board.tasks.count == 3, let task = board.tasks.first else {
    throw ClientFailure.unavailable
  }
  model.pick(board.id, task.string("key"))
  guard card("detail")?.selected?.string("key") == task.string("key") else {
    throw ClientFailure.unavailable
  }
  model.pick(nav.id, second.string("key"))
  guard card("kanban")?.tasks.count == 2, card("detail")?.blocked == true else {
    throw ClientFailure.unavailable
  }
  model.pick(nav.id, first.string("key"))
  model.pick(board.id, task.string("key"))
  if let pos = args.firstIndex(of: "--capture"), args.indices.contains(pos + 1),
    let view = window.contentView
  {
    try await Task.sleep(for: .milliseconds(650))
    view.layoutSubtreeIfNeeded()
    let rect = view.bounds
    guard let bitmap = view.bitmapImageRepForCachingDisplay(in: rect) else {
      throw ClientFailure.unavailable
    }
    view.cacheDisplay(in: rect, to: bitmap)
    guard let png = bitmap.representation(using: .png, properties: [:]) else {
      throw ClientFailure.unavailable
    }
    try png.write(to: URL(fileURLWithPath: args[pos + 1]))
  }
}
