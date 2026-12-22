// Independent presentation contribution. No invocation code or copied schema.
export const name = 'example-agent-preset-labels'
export const inject = ['semanticActions']
export function apply(ctx) {
  const root = '@deepseek-ai/dsh-agent-preset-registry#agentPresets/'
  ctx.semanticActions.annotate(root + 'list', {
    title: '浏览助手预设',
    fields: { id: '标识', isDefault: '默认' },
  })
  ctx.semanticActions.annotate(root + 'read', {
    title: '读取预设详情',
    fields: { agentPreset: '预设标识', content: '插件配置' },
  })
}
