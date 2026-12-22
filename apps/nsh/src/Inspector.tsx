import { signal, View, Scroll } from 'nsh'
import { Action, Label, Space, Icon, Field } from './ui'
import type { Store } from './store'

export function Inspector(p: { s: Store }) {
  const s = p.s,
    objective = signal('')
  const goal = () => s.goal()?.goal
  function change(op: string) {
    const current = goal()
    if (current) void s.run('goal.' + op, { id: current.id, revision: current.revision }, s.selected())
  }
  return (
    <View class="flex-1 bg-background px-4 border-l border-border">
      <View class="flex-row items-center gap-2 h-[50px]">
        <Icon name="compass" tone="faint" />
        <Label text={s.selected() ? '会话工具' : '开始'} />
        <Space />
        <Action
          kind="icon"
          id="maximize"
          label="切换全屏工具"
          icon="maximize"
          onPress={() => {
            s.full.set(!s.full())
          }}
        />
        <Action
          kind="icon"
          id="close-tools"
          label="关闭右侧栏"
          icon="panel"
          selected
          onPress={() => {
            s.full.set(false)
            s.right.set(false)
          }}
        />
      </View>
      <If
        when={!s.selected()}
        else={
          <Scroll class="flex-1" contentClass="gap-4 pb-6">
            <Label text={s.title()} weight={600} size={17} />
            <Label text="本轮任务" weight={500} />
            <If when={!s.tasks().length}>
              <Label text="暂无任务" tone="faint" />
            </If>
            <Each of={s.tasks()} key="index">
              {row => (
                <View class="flex-row items-center gap-2">
                  <Icon name="clock" tone={row().status === 'completed' ? 'primary' : 'faint'} />
                  <Label text={row().content} wrap />
                </View>
              )}
            </Each>
            <If when={s.goal()}>
              <Label text="会话目标" weight={500} />
              <If
                when={goal()}
                else={
                  <View class="gap-2">
                    <Field
                      id="objective"
                      label="目标"
                      placeholder="描述要实现的目标"
                      value={objective()}
                      onChange={(v) => {
                        objective.set(v)
                      }}
                    />
                    <Action
                      kind="primary"
                      label="创建目标"
                      text="创建目标"
                      disabled={!objective().trim() || s.changing()}
                      onPress={() => {
                        void s.run('goal.create', { objective: objective() }, s.selected())
                      }}
                    />
                  </View>
                }
              >
                {g => (
                  <View class="gap-2">
                    <Label text={g().objective} wrap />
                    <If when={g().phase !== 'complete'}>
                      <View class="flex-row gap-2">
                        <Action
                          kind="option"
                          label="暂停或恢复"
                          text={g().phase === 'paused' ? '恢复' : '暂停'}
                          onPress={() => {
                            change(g().phase === 'paused' ? 'resume' : 'pause')
                          }}
                        />
                        <Action
                          kind="option"
                          label="完成目标"
                          text="完成"
                          onPress={() => {
                            change('complete')
                          }}
                        />
                      </View>
                    </If>
                  </View>
                )}
              </If>
              <Label
                text={
                  '轮次 ' + String(s.goal()?.turns ?? 0) + '    步骤 ' + String(s.goal()?.steps ?? 0)
                }
                tone="muted-foreground"
              />
              <Label text="运行轨迹" weight={500} />
              <Each of={s.trace().slice(-18)} key="index">
                {v => <Label text={v()} tone="muted-foreground" size={13} />}
              </Each>
            </If>
          </Scroll>
        }
      >
        <View class="flex-1 items-center justify-center gap-3">
          <Icon name="compassLarge" size={48} tone="hint" />
          <View class="w-full max-w-[380px] gap-3 mt-4">
            <Each of={['工作区文件', '新建终端', '更多工具']}>
              {(title, i) => (
                <View class="border border-border rounded-2xl p-2">
                  <Action
                    label={title()}
                    disabled={i() < 2}
                    onPress={() => {
                      s.panel.set('plugins')
                    }}
                  >
                    <Icon
                      name={i() === 0 ? 'files' : i() === 1 ? 'terminal' : 'tools'}
                      tone={i() === 2 ? 'hint' : 'primary'}
                    />
                    <View>
                      <Label text={title()} weight={500} />
                      <If when={i() < 2}>
                        <Label text="当前宿主尚未提供此能力" size={12} tone="faint" />
                      </If>
                    </View>
                  </Action>
                </View>
              )}
            </Each>
          </View>
        </View>
      </If>
    </View>
  )
}
