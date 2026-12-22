
import { button, input, label, list, toolbar } from './src/sdk.ts'
export const name = 'native-model-settings'
export const inject = ['ui', 'nativeSurface']

export function apply(ctx) {
  const port = ctx.nativeSurface
  let tab = 'models',
    status = '',
    busy = false
  let revision, submit
  let draft = {}
  const go = (next) => {
    if (next === 'form') {
      revision = port.models?.revision
      submit = port.action('settings.provider')
    }
    tab = next
    status = ''
    draft = {}
    refresh()
  }
  async function save() {
    if (busy || tab !== 'form') return
    busy = true
    try {
      const result = await submit({ ...draft, name: draft.name ?? '', edit: false, revision })
      if (!result.ok) {
        status =
          {
            gateway: '地址必须与宿主授权的网关一致。',
            conflict: '配置已变化或提供商已存在，请重新打开表单。',
            invalid: '请填写有效的提供商、网关和模型 ID。',
            unavailable: '提供商操作已撤回，请重新打开表单。',
            retired: '配置已变更，请重新打开表单。',
          }[result.error] ?? '配置不可用'
        return
      }
      const model = draft.model.trim()
      tab = 'models'
      draft = {}
      status = '已保存。新会话使用 ' + model
    } catch {
      status = '无法添加提供商，请检查路由名称、网关与模型配置。'
    } finally {
      busy = false
      refresh()
    }
  }
  const field = ({ id, label: title, default: initial }) =>
    list(
      'field-' + id,
      [
        label('label-' + id, title, { variant: 'fieldLabel' }),
        input({
          id: 'provider-' + id,
          label: initial ?? { provider: 'acme-gateway', model: 'selfhost/qwen' }[id] ?? title,
          value: draft[id] ?? '',
          change: (value) => {
            if (!busy) draft[id] = value
          },
        }),
      ],
      { variant: 'formGroup', gap: 6 },
    )
  const refresh = ctx.ui.contribute(
    'settings.models',
    () => {
      if (!port.editing) return []
      const snapshot = port.models
      if (!snapshot) return [label('models-unavailable', '模型设置暂不可用', { variant: 'notice' })]
      const choices = snapshot.entries
      const fields = Object.fromEntries(snapshot.fields.map((item) => [item.id, item]))
      const select = port.action('settings.select')
      const card = (provider, model, i) => {
        const configured = !!model
        const selected = snapshot.selected?.provider === provider && snapshot.selected?.model === model
        const key = 'provider-card-' + i
        return list(
          key,
          [
            toolbar(key + '-top', [
              label(key + '-title', configured ? provider : 'DeepSeek', { variant: 'cardTitle' }),
              label(key + '-id', configured ? model : 'deepseek-official', { variant: 'settingDesc' }),
            ]),
            label(key + '-key', 'API 密钥　?', { variant: 'fieldLabel' }),
            label(
              key + '-env',
              configured ? '宿主环境认证（MAGPIE_API_KEY）' : '留空使用环境认证（DEEPSEEK_API_KEY）',
              { variant: 'credential' },
            ),
            label(
              key + '-status',
              configured
                ? selected
                  ? '新会话将使用此提供商'
                  : '选择此提供商后，在新会话中生效。'
                : '当前 Native 配置仅启用自定义网关。请在下方添加模型提供商。',
              { variant: configured ? 'settingDesc' : 'warning' },
            ),
            button({
              id: key + '-custom',
              label: '›  自定义设置',
              variant: 'customize',
              press: () => go('form'),
            }),
            toolbar(
              key + '-actions',
              [
                button({
                  id: key + '-cancel',
                  label: '取消',
                  variant: 'outline',
                  press: () => ctx.ui.dismiss(),
                }),
                button({
                  id: 'route-' + i,
                  label: configured && selected ? '已选择' : '保存',
                  variant: 'solid',
                  disabled: !configured || selected || !select,
                  async press() {
                    if (!configured || !select) return
                    const result = await select({ provider, model })
                    status = result.ok ? '新会话将使用 ' + model : '选择已失效，请重试。'
                    refresh()
                  },
                }),
              ],
              { variant: 'providerActions' },
            ),
          ],
          { variant: 'providerCard' },
        )
      }
      return list(
        'models-card',
        [
          label('model-header', '模型', { variant: 'modelHeading' }),
          label('model-intro', '填入各提供商的 API 密钥即可使用其模型。', { variant: 'description' }),
          ...(choices.length
            ? choices.map(({ provider, model }, i) => card(provider, model, i))
            : [card('deepseek-official', '', 0)]),
          ...(tab === 'form'
            ? [
                list(
                  'model-editor',
                  [
                    toolbar(
                      'protocol-switch',
                      [
                        button({
                          id: 'catalog-option',
                          label: '第三方模型提供商',
                          variant: 'chip',
                          disabled: true,
                          press: () => {},
                        }),
                        button({
                          id: 'custom-option',
                          label: '自定义模型 API',
                          selected: true,
                          variant: 'chip',
                          press: () => go('form'),
                        }),
                      ],
                      { variant: 'segmented' },
                    ),
                    label(
                      'api',
                      '连接中转站、自部署服务或其他兼容 OpenAI 协议的接口，需填写 API 地址、协议和模型。',
                      { variant: 'settingDesc' },
                    ),
                    field(fields.provider),
                    label('route-hint', '以小写字母开头的标识，在请求中唯一标识该提供商。', {
                      variant: 'settingDesc',
                    }),
                    field(fields.name),
                    field(fields.url),
                    label('protocol-title', 'API 协议', { variant: 'fieldLabel' }),
                    label('protocol-name', 'OpenAI Chat Completions', { variant: 'credential' }),
                    field(fields.model),
                    label('security', 'API 密钥由宿主环境提供，仅接受已授权网关。', {
                      variant: 'settingDesc',
                    }),
                    toolbar(
                      'provider-buttons',
                      [
                        button({
                          id: 'cancel-provider',
                          label: '取消',
                          variant: 'outline',
                          disabled: busy,
                          press: () => go('models'),
                        }),
                        button({
                          id: 'save-provider',
                          label: '创建提供商',
                          variant: 'solid',
                          disabled: busy || !submit?.current(),
                          press: save,
                        }),
                      ],
                      { variant: 'providerActions' },
                    ),
                  ],
                  { variant: 'providerCard', gap: 12 },
                ),
              ]
            : [
                button({
                  id: 'add-provider',
                  label: '添加模型提供商',
                  style: { ariaLabel: '添加模型提供商 · Add a custom provider' },
                  icon: 'add',
                  variant: 'addProvider',
                  disabled: !port.action('settings.provider'),
                  press: () => go('form'),
                }),
              ]),
          ...(tab === 'form' && !submit?.current()
            ? [
                label('model-status', '模型设置权限或提供者已变化。取消后重新打开表单。', {
                  variant: 'notice',
                }),
              ]
            : status
              ? [label('model-status', status, { variant: 'notice' })]
              : []),
        ],
        { variant: 'models', gap: 12 },
      )
    },
    {
      id: 'settings-models',
      purpose: '管理自定义模型路由',
      actions: [
        {
          id: 'models.add',
          node: 'save-provider',
          label: '保存提供商',
          description: '通过 DSH 设置写入自定义提供商',
          affects: ['llm.providers'],
          external: true,
        },
      ],
    },
  )
  ctx.effect(() => port.subscribe(refresh))
}
