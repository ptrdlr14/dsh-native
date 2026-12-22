import SwiftUI

extension Workspace {
  func matchesSource(_ entry: Object, _ node: Object) -> Bool {
    guard node["active"] as? Bool != false, node["conflict"] as? Bool != true,
      ["navigator.v1", "kanban.v1", "calendar.v1", "statistics.v1", "detail.v1"].contains(
        node.string("renderer")),
      let traits = entry["implements"] as? [String], traits.contains("tasks.v1"),
      (node["requires"] as? [String] ?? []).allSatisfy({ traits.contains($0) })
    else { return false }
    return node.rows("contexts").allSatisfy { scope in
      let source = scope.object("source")
      return (scope["dimension"] as? String ?? "project") == "project"
        && entry.string("subject") == "application"
        && source.string("id") == entry.string("id")
        && source["version"] as? Int == entry["version"] as? Int
    }
  }
  // Resolve links using the Host's authorized topological plan. Occurrence IDs
  // already include parent paths. Never match equal row IDs across bindings.
  var cards: [Card] {
    var projects: [Object] = []
    var rows: [Object] = []
    for source in entries {
      let ref = source.string("ref")
      guard let feed = taskFeed(ref) else { continue }
      let prefix = ref + "/"
      for project in feed.rows("contexts") {
        var p = project
        p["origin"] = ref
        p["key"] = prefix + p.string("id")
        p["source"] = source.string("id")
        p["version"] = source["version"]
        projects.append(p)
      }
      for (i, item) in feed.rows("items").enumerated() {
        var row = item
        row["origin"] = ref
        row["key"] = prefix + (item.string("id").isEmpty ? "row-\(i)" : item.string("id"))
        row["project"] = prefix + item.string("contextId")
        rows.append(row)
      }
    }
    var output: [String: [String: Object]] = [:]
    var cards: [Card] = []
    for node in plan {
      let id = node.string("id")
      var input = [String: Object]()
      var blocked =
        node["active"] as? Bool == false || (node["conflict"] as? Bool) == true
        || node.string("renderer").isEmpty
      for edge in node.rows("inputs") {
        let upstream = edge.string("from")
        if let value = output[upstream]?[edge.string("output")] {
          input[edge.string("input")] = value
        } else if edge.string("input") == "context"
          && (picks[upstream] != nil || output[upstream] == nil)
        {
          blocked = true
        }
      }
      for name in node["required"] as? [String] ?? [] where input[name] == nil { blocked = true }
      let allowed = Set(entries.filter { matchesSource($0, node) }.map { $0.string("ref") })
      var visible = rows.filter { allowed.contains($0.string("origin")) }
      var choices = projects.filter { allowed.contains($0.string("origin")) }
      for scope in node.rows("contexts") {
        guard (scope["dimension"] as? String ?? "project") == "project" else {
          blocked = true
          break
        }
        let src = scope.object("source")
        choices = choices.filter {
          $0.string("source") == src.string("id") && $0["version"] as? Int == src["version"] as? Int
            && $0.string("id") == scope.string("id")
        }
        guard let key = choices.first?.string("key") else {
          blocked = true
          break
        }
        visible = visible.filter { $0.string("project") == key }
      }
      if let context = input["context"] {
        visible = visible.filter { $0.string("project") == context.string("key") }
      }
      if !blocked {
        output[id] = [:]
        if node.string("renderer") == "navigator.v1",
          let selected = choices.first(where: { $0.string("key") == picks[id] })
        {
          output[id]?["context"] = selected
        }
        if ["kanban.v1", "calendar.v1"].contains(node.string("renderer")),
          let selected = visible.first(where: { $0.string("key") == picks[id] })
        {
          output[id]?["task"] = selected
        }
      }
      let selected = input["task"].flatMap { task in
        visible.first(where: { $0.string("key") == task.string("key") })
      }
      cards.append(
        Card(
          id: id, node: node, tasks: blocked ? [] : visible, projects: blocked ? [] : choices,
          selected: selected, blocked: blocked))
    }
    return cards
  }
  func pick(_ id: String, _ value: String?) {
    var changed: Set<String> = [id]
    for node in plan
    where node.rows("inputs").contains(where: { changed.contains($0.string("from")) }) {
      changed.insert(node.string("id"))
      picks[node.string("id")] = nil
    }
    picks[id] = value
  }
}

struct Board: View {
  @ObservedObject var model: Workspace
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        ForEach(model.cards) { card in
          let renderer = card.node.string("renderer")
          VStack(alignment: .leading, spacing: 12) {
            Text(
              [
                "navigator.v1": "项目选择", "statistics.v1": "完成概览", "kanban.v1": "状态看板",
                "detail.v1": "任务详情", "calendar.v1": "截止日历",
              ][renderer] ?? card.node.object("view").string("id")
            ).font(.headline)
            if card.blocked {
              Text("等待上游输入或视图恢复").foregroundStyle(.secondary)
            } else if renderer == "navigator.v1" {
              HStack {
                Button("不限项目") { model.pick(card.id, nil) }
                ForEach(card.projects.indices, id: \.self) { index in
                  let project = card.projects[index]
                  Button(project.string("title")) { model.pick(card.id, project.string("key")) }
                    .tint(model.picks[card.id] == project.string("key") ? .accentColor : .secondary)
                    .buttonStyle(.borderedProminent)
                }
              }
            } else if renderer == "statistics.v1" {
              let count = card.tasks.count
              let done = card.tasks.filter { $0.string("status") == "completed" }.count
              ProgressView(value: Double(done), total: Double(max(1, count))).tint(.teal)
              Text("已完成 \(done) / \(count)").foregroundStyle(.secondary)
            } else if renderer == "kanban.v1" || renderer == "calendar.v1" {
              ForEach(card.tasks.indices, id: \.self) { index in
                let row = card.tasks[index]
                Button {
                  model.pick(card.id, row.string("key"))
                } label: {
                  HStack {
                    Circle().fill(
                      row.string("status") == "completed"
                        ? Color.teal : row.string("status") == "in_progress" ? .blue : .secondary
                    ).frame(width: 8, height: 8)
                    Text(row.string("title"))
                    Spacer()
                    Text(row.string("due")).font(.caption).foregroundStyle(.secondary)
                    if model.picks[card.id] == row.string("key") { Image(systemName: "checkmark") }
                  }.contentShape(Rectangle())
                }.buttonStyle(.plain)
              }
              if card.tasks.isEmpty { Text("没有可显示的任务").foregroundStyle(.secondary) }
            } else if renderer == "detail.v1" {
              if let task = card.selected {
                Text(task.string("title")).font(.title3)
                Text([task.string("context"), task.string("due")].joined(separator: " · "))
                  .foregroundStyle(.secondary)
              } else {
                Text("选择任务查看详情")
              }
            } else {
              Text("此版本尚未提供该视图").foregroundStyle(.secondary)
            }
          }.padding(18).frame(maxWidth: .infinity, alignment: .leading)
            .background(
              Color(nsColor: .controlBackgroundColor), in: RoundedRectangle(cornerRadius: 14)
            )
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(.quaternary))
        }
        if model.plan.isEmpty { Text("等待组合定义…").foregroundStyle(.secondary) }
      }.padding(24)
    }
  }
}
