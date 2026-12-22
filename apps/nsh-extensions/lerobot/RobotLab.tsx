import { Canvas, View, Scroll, Text, signal, computed, windowSize, token, type JSX } from 'nsh'
import type { ExtensionAPI, Presentation as Store } from '../../nsh/src/extension-api'
import { drawArm, forward, type Joint, type Simulation } from './geometry'

export default function activate(api: ExtensionAPI) {
  const { Label, Icon, Space, Action, Choice, JointSlider, Commands } = api.ui
  const writable = (s: Store) => s.writable()
  const panels = ['三维姿态展示', '关节控制', '示教时间轴', '回放控制']
  const hidden = (s: Store) => s.currentCopy().hidden ?? []
  const shown = (s: Store, index: number) => !hidden(s).includes(panels[index])
  api.registerRenderer({
    id: 'arm.spatial',
    title: '机械臂实验室',
    trait: 'robot.pose.v1',
    icon: 'arm',
    render: s => <RobotLab s={s} />,
  })
  const presets = [
    { id: 'home', label: '初始姿态' },
    { id: 'reach', label: '伸展' },
    { id: 'grip', label: '抓取' },
    { id: 'lift', label: '抬起' },
  ]

  function Card(p: { children: JSX.Element }) {
    return <View class="bg-layer border border-border rounded-[18px] p-4 gap-3">{p.children}</View>
  }
  function Value(p: { text: string }) {
    return (
      <Text style={{ fontSize: 13, fontVariant: ['tabular-nums'], color: token('primary') }}>
        {p.text}
      </Text>
    )
  }

  function Controls(p: { s: Store; data: Simulation }) {
    const s = p.s
    const angle = signal('iso')
    const input = signal<{ joint: string; value: number; revision: number }>()
    const pending = () => p.data.playing || s.changing() || !writable(s)
    const values = computed(() =>
      p.data.joints.map((joint, i) => {
        const local = input()
        return local && local.revision === p.data.revision && local.joint === joint.name
          ? local.value
          : p.data.values[i]
      }),
    )
    const point = computed(() => forward(values()).end)
    async function run(
      action: string,
      fields: Record<string, unknown> = {},
      revision = p.data.revision,
    ) {
      if (s.changing() || !writable(s)) return
      await s.invoke({ action, revision, ...fields })
      input.set(undefined)
    }
    function adjust(joint: Joint, value: number) {
      const revision = input()?.revision ?? p.data.revision
      void run('adjust', { joint: joint.name, value }, revision)
    }
    const narrow = () => windowSize().width - (s.sidebar() ? 280 : 0) < 795
    return (
      <Scroll class="flex-1" contentClass="pb-5 gap-4">
        <View style={{ flexDirection: narrow() ? 'column' : 'row', gap: 16 }}>
          <If when={shown(s, 0)}>
            <View style={{ flex: narrow() ? undefined : 1 }}>
              <Card>
                <View class="flex-row items-center gap-2">
                  <Label text="SO-100" weight={600} size={17} />
                  <View class="size-1.5 rounded-full bg-joint" />
                  <Label text={p.data.playing ? '回放中' : '在线'} tone="joint" size={12} />
                  <Space />
                  <Choice
                    id="projection"
                    label="视角"
                    items={[
                      { title: '立体视图', value: 'iso' },
                      { title: '侧视图', value: 'side' },
                      { title: '俯视图', value: 'top' },
                    ]}
                    value={angle()}
                    change={(v) => {
                      angle.set(v)
                    }}
                  />
                </View>
                <View class="bg-stage rounded-xl overflow-hidden">
                  <Canvas
                    testID="arm"
                    accessibilityLabel="SO-100 模拟姿态"
                    style={{ height: narrow() ? 300 : 348 }}
                    draw={(cx, size) => {
                      drawArm(cx, size, values(), angle())
                    }}
                  />
                  <View class="absolute left-3 top-3">
                    <Label text="LeRobot.js   /   STS3215" size={12} tone="faint" />
                  </View>
                  <View class="absolute left-3 bottom-3 flex-row items-center gap-3">
                    <Each of={['X', 'Y', 'Z']}>
                      {(a, i) => <Value text={a() + '  ' + String(Math.round(point()[i()]))} />}
                    </Each>
                  </View>
                </View>
                <View class="flex-row items-center gap-2">
                  <Each of={presets} key={v => v.id}>
                    {preset => (
                      <Action
                        kind="option"
                        id={'pose-' + preset().id}
                        label={preset().label}
                        text={preset().label}
                        disabled={pending()}
                        onPress={() => {
                          void run('preset', { name: preset().id })
                        }}
                      />
                    )}
                  </Each>
                </View>
              </Card>
            </View>
          </If>
          <If when={shown(s, 1)}>
            <View style={{ width: narrow() || !shown(s, 0) ? '100%' : 346 }}>
              <Card>
                <View class="flex-row items-center h-[34px]">
                  <Label text="关节控制" size={17} weight={600} />
                  <Space />
                  <Label text="6 个模拟电机" size={12} tone="faint" />
                </View>
                <Each of={p.data.joints} key={j => j.name}>
                  {(j, i) => (
                    <View class="gap-1">
                      <View class="flex-row items-center gap-2">
                        <Label text={'0' + String(j().id)} tone="hint" size={12} />
                        <Label text={j().label} weight={500} />
                        <Space />
                        <Value text={String(values()[i()]) + j().unit} />
                      </View>
                      <View class="flex-row gap-2 items-center">
                        <Action
                          kind="icon"
                          icon="minus"
                          id={'less-' + j().name}
                          label={'减小' + j().label}
                          disabled={pending() || values()[i()] <= j().min}
                          onPress={() => {
                            adjust(j(), Math.max(j().min, values()[i()] - 5))
                          }}
                        />
                        <View class="flex-1">
                          <JointSlider
                            id={'joint-' + j().name}
                            label={j().label}
                            value={values()[i()]}
                            min={j().min}
                            max={j().max}
                            disabled={pending()}
                            preview={(value) => {
                              input.set({
                                joint: j().name,
                                value,
                                revision: input()?.revision ?? p.data.revision,
                              })
                            }}
                            change={(value) => {
                              adjust(j(), value)
                            }}
                          />
                        </View>
                        <Action
                          kind="icon"
                          icon="add"
                          id={'more-' + j().name}
                          label={'增大' + j().label}
                          disabled={pending() || values()[i()] >= j().max}
                          onPress={() => {
                            adjust(j(), Math.min(j().max, values()[i()] + 5))
                          }}
                        />
                      </View>
                    </View>
                  )}
                </Each>
              </Card>
            </View>
          </If>
        </View>
        <If when={shown(s, 2) || shown(s, 3) || p.data.playing}>
          <Card>
            <View class="flex-row items-center gap-3">
              <Label text="示教序列" size={16} weight={600} />
              <Label
                text={String(p.data.frames.length) + ' / ' + String(p.data.capacity)}
                tone="faint"
                size={13}
              />
              <Space />
              <If when={shown(s, 2) && writable(s)}>
                <Action
                  id="capture"
                  label="记录姿态"
                  kind="option"
                  icon="add"
                  text="记录姿态"
                  disabled={pending() || p.data.frames.length >= p.data.capacity}
                  onPress={() => {
                    void run('capture')
                  }}
                />
              </If>
              <If when={writable(s) && (shown(s, 3) || p.data.playing)}>
                <If
                  when={p.data.playing}
                  else={
                    <Action
                      id="play"
                      label="回放"
                      kind="primary"
                      text="回放"
                      disabled={pending() || p.data.frames.length < 2}
                      onPress={() => {
                        void run('play')
                      }}
                    />
                  }
                >
                  <Action
                    id="stop-motion"
                    label="停止回放"
                    kind="primary"
                    text="停止回放"
                    disabled={s.changing()}
                    onPress={() => {
                      void run('stop')
                    }}
                  />
                </If>
              </If>
            </View>
            <If when={shown(s, 2)}>
              <If
                when={!p.data.frames.length}
                else={
                  <Scroll horizontal class="h-[118px]" contentClass="gap-2 flex-row">
                    <Each of={p.data.frames} key="index">
                      {(frame, index) => (
                        <View
                          class="rounded-xl bg-stage px-2 py-1 gap-1"
                          style={{
                            width: 126,
                            borderWidth: 1,
                            borderColor: p.data.frame === index() ? token('primary') : token('border'),
                          }}
                        >
                          <View class="flex-row items-center">
                            <Label
                              text={'姿态 ' + String(index() + 1)}
                              tone="muted-foreground"
                              size={12}
                            />
                            <Space />
                            <Action
                              kind="icon"
                              icon="close"
                              size={13}
                              label={'移除姿态 ' + String(index() + 1)}
                              disabled={pending()}
                              onPress={() => {
                                void run('remove', { index: index() })
                              }}
                            />
                          </View>
                          <Action
                            kind="frame"
                            id={'frame-' + String(index())}
                            label={'恢复姿态 ' + String(index() + 1)}
                            disabled={pending()}
                            onPress={() => {
                              void run('recall', { index: index() })
                            }}
                          >
                            <Canvas
                              style={{ width: 90, height: 77 }}
                              draw={(cx, size) => {
                                drawArm(cx, size, frame(), 'iso')
                              }}
                            />
                          </Action>
                        </View>
                      )}
                    </Each>
                  </Scroll>
                }
              >
                <View class="items-center justify-center h-[82px] gap-2">
                  <Icon name="compass" size={22} tone="hint" />
                  <Label text="记录两个或更多姿态后，可按顺序回放。" size={13} tone="faint" />
                </View>
              </If>
            </If>
          </Card>
        </If>
        <Label
          text="仅模拟关节与姿态，坐标为示意单位。未连接串口，姿态不适用于实体机械臂。"
          size={12}
          tone="faint"
          wrap
        />
      </Scroll>
    )
  }

  function RobotLab(p: { s: Store }) {
    const s = p.s
    const state = computed(() => {
      const arm = s.payload() as Partial<Simulation> | null
      if (
        arm?.simulation &&
        arm.device === 'SO-100' &&
        arm.joints?.length === 6 &&
        arm.values?.length === 6 &&
        arm.values.every(v => Number.isFinite(v)) &&
        Array.isArray(arm.frames) &&
        arm.frames.length <= 24 &&
        arm.frames.every(frame => frame.length === 6 && frame.every(v => Number.isFinite(v)))
      )
        return arm as Simulation
      return undefined
    })
    return (
      <View class="flex-1 px-6 pt-5 gap-4">
        <View class="flex-row items-center gap-3">
          <Label text="SO-100" weight={600} size={21} />
          <View class="rounded-lg bg-badge px-2 py-1">
            <Label text="模拟环境" tone="badge-ink" size={12} />
          </View>
          <If when={!writable(s)}>
            <Label text="只读" tone="faint" />
          </If>
          <Space />
          <If when={writable(s) ? state() : undefined}>
            {data => <Action id="control-lease" kind="option" label="独占控制"
              text={data().leased ? '释放控制权' : '独占控制 30 秒'}
              disabled={s.changing() || data().playing}
              onPress={() => {
                void s.invoke({ action: data().leased ? 'release' : 'acquire', revision: data().revision })
              }}/>}
          </If>
          <Commands
            id="panel-options"
            label="选择面板"
            kind="option"
            text="面板"
            icon="sliders"
            items={panels.map((label, i) => ({
              text: (shown(s, i) ? '隐藏' : '显示') + label,
              disabled: shown(s, i) && panels.filter((_, index) => shown(s, index)).length === 1,
              onPress: () => {
                const current = hidden(s)
                const next = shown(s, i) ? [...current, label] : current.filter(v => v !== label)
                s.updateCopy({ hidden: next })
              },
            }))}
          />
          <Action
            id="exit-robot"
            kind="icon"
            label="返回会话"
            icon="close"
            onPress={() => {
              s.close()
            }}
          />
        </View>
        <If when={s.notice() || state()?.error}>
          <Label text={s.notice() || '模拟读取异常，回放已停止。'} tone="danger" />
        </If>
        <If
          when={state()}
          else={<Label text={s.online() ? '正在同步姿态…' : '模拟器未连接或已卸载'} tone="faint" />}
        >
          {data => <Controls s={s} data={data()} />}
        </If>
      </View>
    )
  }
}
