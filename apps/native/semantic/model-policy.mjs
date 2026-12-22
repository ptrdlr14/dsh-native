import { z } from 'zod'
import { routes } from '../profile.mjs'

function endpoint(value) {
  const url = new URL(value)
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !['https:', 'http:'].includes(url.protocol)
  )
    throw Error('invalid gateway')
  return url.href.replace(/\/+$/, '')
}
export const allowed = endpoint((process.env.MAGPIE_TARGET || 'http://127.0.0.1:3425') + '/v1')
export const routeFields = {
  provider: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9-]{0,47}$/)
    .refine((id) => id !== 'constructor'),
  model: z
    .string()
    .trim()
    .regex(/^[-a-zA-Z0-9._/:]{1,128}$/),
}
export const providerInput = z.strictObject({
  ...routeFields,
  name: z.string().trim().max(80),
  url: z.string().max(1024),
  edit: z.boolean(),
  revision: z.int().nonnegative(),
})
const error = (reason) => ({ accepted: false, reason })

// Schemastery serializes a graph of nodes. Expose only approved fields, never
// serialized config, headers, arbitrary references, or credentials.
export function modelSettings(ctx) {
  const section = ctx.settings.describe({ redactSecrets: true }).find((d) => d.ns === 'llm-pi-ai')
  if (!section) throw Error('Missing model settings')
  const { refs, uid } = section.schema
  const providers = refs[refs[uid].dict.providers]
  const fields = refs[providers.inner].dict
  const model = refs[refs[fields.models].inner].dict
  const profile = [
    ['provider', 'Provider ID', refs[providers.sKey]],
    ['name', '显示名称', refs[fields.displayName]],
    ['url', 'API 地址', refs[fields.baseURL]],
    ['model', '模型 ID', refs[model.id]],
  ]
  if (
    !refs[fields.api].list.some((k) => refs[k].value === 'openai-completions') ||
    profile.some(([, , node]) => node.type !== 'string')
  )
    throw Error('Unsupported model schema')
  const entries = routes(ctx).map(({ provider, model }) => {
    const current = section.value.providers[provider]
    return {
      provider,
      model,
      name: current?.displayName ?? provider,
      editable:
        current?.api === 'openai-completions' &&
        current.baseURL === allowed &&
        current.models?.length === 1,
    }
  })
  return {
    revision: section.revision,
    entries,
    selected: ctx.nativeModels.route ?? null,
    protocol: 'openai-completions',
    fields: profile.map(([id, label, node]) => ({
      id,
      label,
      type: node.type,
      required: id !== 'name',
      ...(id === 'url' ? { default: allowed, readOnly: true } : {}),
    })),
  }
}

export async function saveProvider(ctx, input) {
  const parsed = providerInput.safeParse(input)
  if (!parsed.success) return error('invalid')
  const { provider, name, url, model, revision, edit } = parsed.data
  try {
    if (endpoint(url) !== allowed) return error('gateway')
  } catch {
    return error('gateway')
  }
  const before = modelSettings(ctx)
  if (revision !== before.revision) return error('conflict')
  const known = before.entries.find((row) => row.provider === provider)
  if (edit ? !known?.editable : !!known) return error('conflict')
  const previous = ctx.configEditor.entries().find((e) => e.options.id === 'llm-pi-ai')?.options.config
    ?.providers?.[provider]
  if (previous && !edit) return error('conflict')
  const existing = edit ? previous?.models?.[0] : undefined
  await ctx.settings.update(
    'llm-pi-ai',
    {
      providers: {
        [provider]: {
          displayName: name || provider,
          baseURL: allowed,
          api: 'openai-completions',
          apiKeyEnv: 'MAGPIE_API_KEY',
          models: [{ ...existing, id: model, name: model }],
        },
      },
    },
    revision,
  )
  await ctx.loader.await()
  if (!(await ctx.llm.listModels(provider)).some((m) => m.id === model)) return error('unavailable')
  ctx.nativeModels.route = { provider, model }
  ctx.emit('native/models-changed')
  return { accepted: true }
}
