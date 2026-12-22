import SemanticCompositions from '@deepseek-ai/dsh-semantic-compositions'
import ApprovalService from '@deepseek-ai/dsh-user-approval'
import { composer } from './composer.mjs'
import { CommandRuntime } from '@deepseek-ai/dsh-commands'
import RemoteAccess from '@deepseek-ai/dsh-api-remote-access'
import { conversations, providers, compositions, shell, goalPanel } from './workspace.mjs'
import { SemanticRegistry } from './registry.mjs'
import { sessions, todos, progress } from './contributions.mjs'

export async function installSemantic(ctx, policy) {
  if (!ctx.get('remoteAccess')) await ctx.plugin(RemoteAccess)
  if (!ctx.get('semanticCompositions')) await ctx.plugin(SemanticCompositions)
  if (!ctx.get('commands')) await ctx.plugin(CommandRuntime)
  if (!ctx.get('semantic')) await ctx.plugin(SemanticRegistry, policy)
  for (const plugin of [
    sessions,
    todos,
    progress,
    conversations,
    providers,
    compositions,
    shell,
    goalPanel,
  ]) {
    await ctx.plugin(plugin)
  }
  await ctx.plugin(ApprovalService, { policy: 'ask' })
  await ctx.plugin(composer)
  if (ctx.get('pluginPackages')?.resolution && policy.builtinPackages) {
    // Ordinary Loader entries publish their own ./typert artifacts. Builtins have no package specifier.
    const loader = await import('@deepseek-ai/dsh-typert-loader')
    await ctx.plugin(loader, { packages: policy.builtinPackages })
  } else if (ctx.get('semanticActions')) {
    const { TYPERT } = await import('../../../packages/llm/llm/lib/typert.host.js')
    await ctx.plugin({
      name: 'native-llm-manifest',
      inject: ['typert'],
      apply(c) {
        c.typert.register(TYPERT)
      },
    })
  }
}
