// Native semantic adapters. DSH owns sessions, commands and the Todo fold.
function tasks(ctx, agent, detail = false) {
  const { values } = ctx.sessionProjections.getProjections(agent.session, ['todos'])
  if (!Object.hasOwn(values, 'todos')) return undefined
  const rows = values.todos
  return {
    state: rows === null ? 'empty' : 'available',
    total: rows?.length ?? 0,
    ...(detail ? { items: rows?.map(({ content, status }) => ({ content, status })) ?? [] } : {}),
    completed: rows?.filter((row) => row.status === 'completed').length ?? 0,
  }
}

export const sessions = {
  name: 'semantic-session',
  inject: ['semantic'],
  apply(ctx) {
    ctx.semantic.define({
      id: 'dsh.session',
      version: 1,
      title: '会话',
      relation: 'subject',
      contract: { summary: { implements: ['status'], fields: { status: 'string' } } },
      summary: (agent) => ({ status: agent.status }),
    })
  },
}

export const todos = {
  name: 'semantic-todo',
  inject: ['semantic', 'sessionProjections'],
  apply(ctx) {
    const fields = { state: ['empty', 'available'], completed: 'integer', total: 'integer' }
    ctx.semantic.define({
      id: 'dsh.session.tasks',
      version: 1,
      title: '本轮任务',
      relation: 'hasTasks',
      contract: {
        summary: { implements: ['progress'], fields },
        read: {
          implements: ['progress', 'collection', 'tasks.v1'],
          // Whole-list replacement provides no durable row IDs or individual writes.
          tasks: { titleField: 'content' },
          fields: {
            ...fields,
            items: [{ content: 'string', status: ['pending', 'in_progress', 'completed'] }],
          },
          replace: 'whole',
        },
      },
      available: (agent) => tasks(ctx, agent) !== undefined,
      summary: (agent) => tasks(ctx, agent),
      read: (agent) => tasks(ctx, agent, true),
    })
  },
}

// Only this exact implementation is published. A new same-name DSH command
// must supply its own semantic contribution to become callable.
export const progress = {
  name: 'semantic-progress-command',
  inject: ['semantic', 'commands', 'sessionProjections'],
  apply(ctx) {
    const command = {
      name: 'progress',
      description: '查看本轮任务进度',
      recordInput: false,
      handler({ agent, signal }) {
        signal.throwIfAborted()
        const value = tasks(ctx, agent)
        if (!value) return { kind: 'error', text: '任务投影不可用' }
        return { kind: 'success', text: '已完成 ' + value.completed + ' / ' + value.total }
      },
    }
    ctx.commands.register(command)
    ctx.semantic.define({
      id: 'dsh.command.progress',
      version: 1,
      title: command.description,
      relation: 'supports',
      command,
      available: (agent) => tasks(ctx, agent) !== undefined,
    })
  },
}
