import {
  Image,
  Text,
  View,
  colorScheme,
  token,
  reduceMotion,
  type JSX,
  type ViewRef,
  windowSize,
  type ViewStyle,
} from 'nsh'
import {
  Slider,
  Popover,
  Command,
  Button,
  Dialog,
  Input,
  Menu,
  MenuItem,
  Select,
  TextView,
} from 'nsh/base'
import { icons, type Glyph } from './icons'

export type Tone =
  | 'foreground'
  | 'muted-foreground'
  | 'faint'
  | 'hint'
  | 'folder'
  | 'primary'
  | 'primary-foreground'
  | 'badge-ink'
  | 'danger'
  | 'joint'
export const motion = { press: 110, pane: 160 }
export function transition(duration: number): ViewStyle {
  return {
    transitionProperty: 'all',
    transitionDuration: reduceMotion() ? 0 : duration,
    transitionTimingFunction: 'ease-out',
  }
}
export function Icon(p: { name: Glyph; size?: number; width?: number; height?: number; tone?: Tone }) {
  return (
    <Image
      src={p.name === 'wordmark' && colorScheme() === 'dark' ? icons.wordmarkDark : icons[p.name]}
      fadeDuration={0}
      style={{
        width: p.width ?? p.size ?? 16,
        height: p.height ?? p.size ?? 16,
        tintColor: p.name === 'wordmark' ? undefined : token(p.tone ?? 'foreground'),
        flexShrink: 0,
      }}
    />
  )
}
export function Label(p: {
  text: string
  size?: number
  tone?: Tone
  weight?: number
  wrap?: boolean
  center?: boolean
}) {
  return (
    <Text
      style={{
        color: token(p.tone ?? 'foreground'),
        fontSize: p.size ?? 14,
        fontFamily: 'PingFang SC',
        fontWeight: p.weight ?? 'normal',
        lineHeight: (p.size ?? 14) + 6,
        numberOfLines: p.wrap ? undefined : 1,
        textAlign: p.center ? 'center' : 'left',
        flexShrink: 1,
      }}
    >
      {p.text}
    </Text>
  )
}
export function SuggestionBox(p: {
  width: number
  anchor?: ViewRef
  open: boolean
  close: () => void
  children: JSX.Element
}) {
  return (
    <Popover
      open={p.open}
      anchor={p.anchor}
      placement="top"
      offset={6}
      align="start"
      margin={10}
      popupStyle={{
        width: p.width,
        height: Math.min(340, windowSize().height * 0.43),
        ...transition(motion.press),
      }}
      popupClass="bg-layer border border-border rounded-2xl shadow-md p-1"
      popupStartingStyle={{ opacity: 0 }}
      popupEndingStyle={{ opacity: 0 }}
      onOpenChange={(e) => {
        if (!e.open) p.close()
      }}
    >
      {p.children}
    </Popover>
  )
}
const commandHints: Record<string, [Glyph, string] | undefined> = {
  goal: ['compass', '查看或设置当前会话目标'],
  todo: ['clock', '整理任务与进度'],
  search: ['search', '查找已连接的会话'],
  access: ['permission', '查看当前权限范围'],
  models: ['models', '选择新会话使用的模型'],
  settings: ['gear', '更改外观和字体'],
}
export function Palette(p: {
  items: { id: string; label: string; keywords: string[]; group: string }[]
  title: string
  choose: (id: string) => void
  cancel: () => void
}) {
  return (
    <Command
      items={p.items}
      placeholder={p.title}
      searchAccessibilityLabel={p.title}
      accessibilityLabel={p.title}
      autoFocus
      onCancel={p.cancel}
      onSelect={(e) => {
        p.choose(e.id)
      }}
      class="flex-1 overflow-hidden rounded-2xl bg-layer"
      searchBarClass="flex-row items-center border-b border-border px-3"
      searchClass="flex-1 h-11 text-sm text-foreground placeholder:text-faint"
      listClass="flex-1 p-1"
      groupClass="px-3 py-2 text-xs text-faint"
      itemClass="h-9 rounded-lg px-3 flex-row items-center hover:bg-accent focus:bg-accent"
      empty={<Label text="没有匹配项" center tone="faint" />}
      renderItem={e => (
        <View class="flex-1 flex-row items-center gap-2">
          <Icon name={commandHints[e.id]?.[0] ?? 'compose'} tone="muted-foreground" size={14} />
          <Label text={e.label} />
          <Label text={e.keywords[0] ?? ''} tone="faint" size={12} />
          <Space />
          <Label text={commandHints[e.id]?.[1] ?? ''} tone="faint" size={12} />
        </View>
      )}
    />
  )
}
export function JointSlider(p: {
  id: string
  label: string
  min: number
  max: number
  value: number
  disabled: boolean
  preview: (value: number) => void
  change: (value: number) => void
}) {
  return (
    <Slider
      min={p.min}
      max={p.max}
      value={p.value}
      step={1}
      testID={p.id}
      accessibilityLabel={p.label}
      disabled={p.disabled}
      class="h-7 flex-row items-center"
      trackClass="h-[5px] flex-1 px-2 rounded-full bg-input"
      indicatorClass="h-full"
      rangeClass="-ml-2 rounded-full bg-primary"
      thumbClass="size-4 rounded-full bg-primary-foreground border-2 border-primary shadow-sm hover:bg-badge active:bg-badge focus-visible:outline-2 focus-visible:outline-primary"
      onChange={(e) => {
        if (typeof e.value === 'number') p.preview(e.value)
      }}
      onChangeEnd={(e) => {
        if (typeof e.value === 'number') p.change(e.value)
      }}
    />
  )
}

export function Space() {
  return <View class="flex-1" />
}
type Kind =
  | 'icon'
  | 'row'
  | 'new'
  | 'history'
  | 'soft'
  | 'send'
  | 'pill'
  | 'primary'
  | 'tab'
  | 'option'
  | 'outline'
  | 'link'
  | 'tile'
  | 'frame'
function control(kind: Kind, selected?: boolean): ViewStyle {
  const base: ViewStyle = {
    ...transition(motion.press),
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 36,
    borderRadius: 12,
    paddingHorizontal: 8,
    backgroundColor: selected ? token('accent') : undefined,
  }
  switch (kind) {
    case 'new':
      return {
        ...base,
        justifyContent: 'center',
        gap: 6,
        height: 38,
        borderWidth: 0.5,
        borderColor: token('input'),
        backgroundColor: token('paper'),
      }
    case 'history':
      return { ...base, height: 32, paddingLeft: 28 }
    case 'tab':
      return { ...base, height: 40, paddingHorizontal: 12 }
    case 'icon':
    case 'soft':
    case 'send': {
      const size = kind === 'send' ? 34 : 28
      return {
        ...base,
        width: size,
        height: size,
        justifyContent: 'center',
        paddingHorizontal: 0,
        borderRadius: kind === 'icon' ? 8 : size / 2,
        backgroundColor:
          kind === 'send' ? token('send') : kind === 'soft' ? token('secondary') : base.backgroundColor,
      }
    }
    case 'pill':
      return { ...base, height: 28, borderRadius: 8, gap: 4 }
    case 'outline':
      return { ...base, paddingHorizontal: 14, justifyContent: 'center', borderWidth: 0.5, borderColor: token('input') }
    case 'primary':
    case 'option':
      return {
        ...base,
        height: kind === 'primary' ? 36 : 34,
        paddingHorizontal: 14,
        justifyContent: 'center',
        backgroundColor: kind === 'primary' ? token('foreground') : token('secondary'),
      }
    case 'frame':
      return { ...base, height: 76, justifyContent: 'center' }
    case 'tile':
      return {
        ...base,
        flex: 1,
        height: 82,
        borderWidth: 1,
        borderColor: token('input'),
        flexDirection: 'column',
        justifyContent: 'center',
        borderRadius: 18,
      }
    case 'link':
      return { ...base, height: 30, gap: 5 }
    default:
      return base
  }
}
interface Item {
  text: string
  icon?: Glyph
  onPress: () => void
  disabled?: boolean
}
export function Action(p: {
  id?: string
  label: string
  text?: string
  icon?: Glyph
  size?: number
  tone?: Tone
  kind?: Kind
  selected?: boolean
  disabled?: boolean
  onPress: () => void
  end?: Glyph
  children?: JSX.Element
}) {
  const kind = () => p.kind ?? 'row'
  const accent = () => p.tone ?? (kind() === 'send' ? 'primary-foreground' : 'foreground')
  return (
    <Button
      testID={p.id}
      accessibilityLabel={p.label}
      selected={p.selected}
      disabled={p.disabled}
      onPress={() => {
        p.onPress()
      }}
      style={control(kind(), p.selected)}
      hoverStyle={
        kind() === 'send' || kind() === 'primary'
          ? { opacity: 0.84 }
          : { backgroundColor: token('accent') }
      }
      activeStyle={{ opacity: 0.63 }}
      disabledStyle={{ opacity: 0.4 }}
      focusVisibleStyle={{ borderWidth: 1, borderColor: token('primary') }}
    >
      <If when={p.icon}>{name => <Icon name={name()} size={p.size} tone={accent()} />}</If>
      <If when={p.text}>
        {t => (
          <Text
            style={{
              fontSize: kind() === 'pill' ? 13 : 14,
              fontFamily: 'PingFang SC',
              fontWeight: kind() === 'new' ? 500 : 'normal',
              numberOfLines: 1,
              flexShrink: 1,
              color: kind() === 'primary' ? token('background') : token(accent()),
            }}
          >
            {t()}
          </Text>
        )}
      </If>
      {p.children}
      <If when={p.end}>{name => <Icon name={name()} size={14} tone="hint" />}</If>
    </Button>
  )
}
export function Field(p: {
  id: string
  label: string
  value: string
  placeholder?: string
  multi?: boolean
  auto?: boolean
  onChange: (text: string) => void
  onSubmit?: () => void
  size?: number
  onHeight?: (h: number) => void
}) {
  return (
    <Input
      testID={p.id}
      accessibilityLabel={p.label}
      value={p.value}
      multiline={p.multi}
      autoFocus={p.auto}
      placeholder={p.placeholder}
      maxLength={p.multi ? 16000 : 256}
      submitBehavior="submit"
      onChange={(e) => {
        p.onChange(e.value)
      }}
      onSubmit={() => p.onSubmit?.()}
      onContentSizeChange={e => p.onHeight?.(e.size.height)}
      style={{
        fontFamily: 'PingFang SC',
        fontSize: p.size ?? 14,
        lineHeight: p.multi ? 24 : 20,
        color: token('foreground'),
        placeholderColor: token('hint'),
        caretColor: token('primary'),
        borderRadius: p.multi ? 0 : 10,
        paddingHorizontal: p.multi ? 6 : 10,
        paddingTop: p.multi ? 4 : 0,
        textAlignVertical: p.multi ? 'top' : 'center',
        height: p.multi ? '100%' : 34,
        backgroundColor: p.multi ? undefined : token('layer'),
        borderWidth: p.multi ? 0 : 0.5,
        borderColor: token('border'),
      }}
    />
  )
}
export function BubbleText(p: { value: string; size: number; markdown: boolean }) {
  return (
    <If
      when={p.markdown}
      else={
        <Text style={{ fontSize: p.size, color: token('foreground'), lineHeight: p.size + 10 }}>
          {p.value}
        </Text>
      }
    >
      <TextView
        selectable
        markdown={p.value}
        styles={{ root: { fontSize: p.size, color: token('foreground') } }}
        classes={{ code: 'bg-secondary rounded px-1', link: 'text-primary' }}
      />
    </If>
  )
}
export function Sheet(p: {
  open: boolean
  compact?: boolean
  title: string
  close: () => void
  width: number
  height: number
  children: JSX.Element
}) {
  return (
    <Dialog
      open={p.open}
      accessibilityLabel={p.title}
      closeOnEscape
      closeOnBackdropPress
      animation={reduceMotion() ? 'none' : 'fade'}
      onOpenChange={(e) => {
        if (!e.open) p.close()
      }}
      backdropClass="bg-mask"
      class="m-auto"
      style={{
        backgroundColor: token('layer'),
        borderRadius: p.compact ? 22 : 28,
        width: p.width,
        height: p.height,
        padding: p.compact ? 24 : 14,
        boxShadow: '0 6px 28px ' + token('shadowink'),
      }}
    >
      <View class={p.compact ? 'flex-row items-center justify-between h-7 mb-3' : 'flex-row items-center justify-between pl-2 h-10 mb-1'}>
        <Label text={p.title} weight={600} size={16} />
        <Action
          kind="icon"
          id="dismiss"
          label="关闭"
          icon="close"
          onPress={() => {
            p.close()
          }}
        />
      </View>
      {p.children}
    </Dialog>
  )
}
export function Commands(p: {
  id: string
  label: string
  icon?: Glyph
  text?: string
  kind?: Kind
  items: Item[]
  top?: boolean
  size?: number
  tone?: Tone
  arrow?: boolean
}) {
  return (
    <Menu
      placement={p.top ? 'top' : 'bottom'}
      align="start"
      offset={5}
      popupClass="min-w-[186px] rounded-2xl p-1.5 border border-border bg-layer shadow-md"
      trigger={
        <View
          testID={p.id}
          accessibilityLabel={p.label}
          style={control(p.kind ?? 'row')}
          hoverStyle={{ backgroundColor: token('accent') }}
          activeStyle={{ opacity: 0.65 }}
          class="focus-visible:ring-2 focus-visible:ring-primary"
        >
          <If when={p.icon}>{name => <Icon name={name()} tone={p.tone} size={p.size} />}</If>
          <If when={p.text}>
            {t => <Label text={t()} tone={p.tone} size={p.kind === 'pill' ? 13 : 14} />}
          </If>
          <If when={p.arrow}>
            <Icon name="angle" size={13} tone="hint" />
          </If>
        </View>
      }
    >
      <Each of={p.items} key={it => it.text}>
        {it => (
          <MenuItem
            onSelect={() => {
              it().onPress()
            }}
            disabled={it().disabled}
            class="flex-row items-center gap-2 px-3 h-9 rounded-lg focus:bg-accent hover:bg-accent active:opacity-70 disabled:opacity-50"
          >
            <If when={it().icon}>{name => <Icon name={name()} size={15} />}</If>
            <Label text={it().text} />
          </MenuItem>
        )}
      </Each>
    </Menu>
  )
}
export function Choice(p: {
  id: string
  label: string
  value: string
  items: { value: string; title: string }[]
  change: (id: string) => void
  placeholder?: string
  plain?: boolean
  icon?: Glyph
  tone?: Tone
}) {
  return (
    <Select
      testID={p.id}
      accessibilityLabel={p.label}
      items={p.items}
      value={p.value || null}
      offset={6}
      onChange={(e) => {
        if (e.value) p.change(e.value)
      }}
      popupClass="min-w-[158px] rounded-2xl p-1.5 bg-layer border border-border shadow-md"
      itemClass="rounded-lg py-2 px-3 text-sm text-foreground focus:bg-accent hover:bg-accent"
      trigger={
        <View
          style={control(p.plain ? 'pill' : 'option')}
          class="hover:bg-accent active:opacity-70 focus-visible:ring-2 focus-visible:ring-primary"
        >
          <If when={p.icon}>{name => <Icon name={name()} tone={p.tone} size={14} />}</If>
          <Label
            text={p.items.find(i => i.value === p.value)?.title ?? p.placeholder ?? p.label}
            tone={p.tone}
            size={13}
          />
          <Icon name="angle" size={14} tone="hint" />
        </View>
      }
    />
  )
}
