import { el, button } from './elements.mjs'

// A renderer consumes authorized declarative bindings. Only its controls initiate operations.
export function evaluate() {
  return {}
}
const mounted = new WeakMap()
export function render(panel, view, binding, preview, invoke) {
  const spec = view.spec.instrument,
    value = binding.feed?.value
  const dims = value?.[spec.dimensions],
    values = value?.[spec.values]
  const frames = value?.[spec.series] ?? []
  const running = !!value?.[spec.active]
  const authorized = !!binding.action && !preview
  const valid =
    Array.isArray(dims) &&
    Array.isArray(values) &&
    dims.length === values.length &&
    dims.every(
      d =>
        d &&
        typeof d.label === 'string' &&
        typeof d.name === 'string' &&
        typeof d.unit === 'string' &&
        Number.isFinite(d.min) &&
        Number.isFinite(d.max) &&
        d.min <= d.max,
    ) &&
    Array.isArray(frames) &&
    frames.every(f => Array.isArray(f) && f.length === dims.length && f.every(Number.isFinite))
  const identity = JSON.stringify([
    view.entry.ref,
    binding.source?.ref,
    binding.action?.ref,
    authorized,
    valid,
    dims,
    spec.kind === 'sequence' ? frames : frames?.length,
    running,
  ])
  let state = mounted.get(panel)
  if (state?.identity !== identity || !panel.contains(state?.body)) {
    const body = el('div', 'instrument')
    const selector = panel.querySelector(':scope > select[data-choice-renderer]')
    panel.replaceChildren(...(selector ? [selector] : []), el('h2', '', view.entry.title), body)
    state = { identity, body, updates: [] }
    mounted.set(panel, state)
    const command = (action, fields = {}) => {
      if (!action || !authorized || !panel.isConnected || mounted.get(panel) !== state) return
      return invoke({ revision: state.value[spec.revision], action, ...fields })
    }
    if (!valid) {
      body.append(
        el(
          'p',
          'empty',
          !binding.source
            ? '来源不可用'
            : binding.feed?.status === 'ready'
              ? '数据与展示声明不匹配'
              : '正在读取数据…',
        ),
      )
      return
    }
    if (spec.kind === 'ranges' || spec.kind === 'measurements') {
      dims.forEach((d, i) => {
        const row = el('label', 'measure'),
          title = el('span', '', d.label),
          reading = el('output')
        const editable = authorized && spec.kind === 'ranges'
        const gauge = el(editable ? 'input' : 'meter')
        if (editable) {
          gauge.type = 'range'
          gauge.disabled = running
          gauge.oninput = () => {
            reading.textContent = gauge.value + d.unit
          }
          gauge.onchange = () =>
            command(spec.controls.adjust, { joint: d.name, value: Number(gauge.value) })
        }
        gauge.min = d.min
        gauge.max = d.max
        gauge.setAttribute('aria-label', d.label)
        row.append(title, gauge, reading)
        body.append(row)
        state.updates.push(data => {
          const current = data[spec.values][i]
          gauge.hidden = !Number.isFinite(current)
          if (Number.isFinite(current)) gauge.value = current
          reading.textContent = Number.isFinite(current) ? current + d.unit : '未知'
        })
      })
      if (authorized && spec.kind === 'ranges') {
        const actions = el('div', 'row')
        for (const preset of spec.presets ?? []) {
          const b = button(preset.title, () => command(spec.controls.preset, { name: preset.name }))
          b.disabled = running
          actions.append(b)
        }
        body.append(actions)
        if (spec.controls.acquire && spec.controls.release) {
          const b = button('独占控制 30 秒', () =>
            command(state.value.leased ? spec.controls.release : spec.controls.acquire),
          )
          b.disabled = running
          state.updates.push(data => {
            b.textContent = data.leased ? '释放控制权' : '独占控制 30 秒'
            b.setAttribute('aria-label', b.textContent)
          })
          body.append(b)
        }
      }
    } else if (spec.kind === 'sequence') {
      if (!frames.length) body.append(el('p', 'empty', '还没有记录姿态'))
      frames.forEach((frame, i) => {
        const row = el('div', 'row')
        const label = '姿态 ' + (i + 1)
        row.append(
          el('strong', '', label),
          el('small', '', frame.map((n, j) => n + dims[j].unit).join(' · ')),
        )
        if (authorized) {
          for (const [title, action] of [
            ['恢复', spec.controls.recall],
            ['移除', spec.controls.remove],
          ]) {
            const b = button(title, () => command(action, { index: i }), title + label)
            b.disabled = running
            row.append(b)
          }
        }
        body.append(row)
        state.updates.push(data => {
          row.classList.toggle('selected', data.frame === i)
        })
      })
      if (authorized) {
        const b = button('记录姿态', () => command(spec.controls.record))
        b.disabled = running || frames.length >= value.capacity
        body.append(b)
      }
    } else if (spec.kind === 'playback') {
      const info = el('span')
      state.updates.push(data => {
        info.textContent = data[spec.active]
          ? '正在回放 · ' +
            (data.operation
              ? data.operation.step + ' / ' + data.operation.total
              : String((data.frame ?? 0) + 1))
          : '已停止 · ' + frames.length + ' 个姿态'
      })
      const row = el('div', 'row')
      row.append(info)
      if (authorized) {
        const b = button(running ? '停止回放' : '回放', () =>
          command(running ? spec.controls.stop : spec.controls.play),
        )
        b.disabled = !running && frames.length < 2
        b.className = 'primary'
        row.append(b)
      }
      body.append(row)
    } else body.append(el('p', 'empty', '当前客户端不支持该展示方式'))
    if (!authorized) body.append(el('small', '', '只读'))
  }
  state.value = value
  for (const update of state.updates) update(value)
}
