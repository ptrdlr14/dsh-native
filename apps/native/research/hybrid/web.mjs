import { channel } from './wire.mjs'
import approved from './approved.mjs'
import { render } from '../studio/live-panels.mjs'
import { readForm, scalarControl, renderOutput } from '../workspace/actions.mjs'
const el = id => document.getElementById(id)
const controls = new Map()
const button = document.createElement('button')
button.className = 'primary'
button.type = 'submit'
let formRef, latest
const client = channel(
  new WebSocket('/semantic/v1/studio'),
  approved,
  {},
  draw,
  code => {
    el('code').textContent = 'NATIVE_PORT=' + location.port + ' pnpm semantic pair ' + code
  },
  () => {
    el('board').hidden = true
    el('pair').hidden = true
    el('state').textContent = '连接中断，请刷新后重新配对'
  },
)
function draw(data) {
  const {
    source,
    detail,
    selection,
    details,
    record,
    weight,
    target,
    fields,
    canRun,
    status,
    result,
    following,
  } = data
  latest = data
  el('pair').hidden = true
  el('board').hidden = false
  el('state').textContent = following ? '● 跟随当前商品' : '已连接'
  const focused = document.activeElement?.classList.contains('record-choice')
  el('list-head').querySelector('small')?.remove()
  el('items').replaceChildren()
  el('detail').replaceChildren()
  if (source?.spec) {
    render({
      root: el('items'),
      head: el('list-head'),
      view: source,
      links: selection,
      choose: data.select,
      preview: true,
      retry: () => location.reload(),
    })
    if (focused) el('items').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true })
  } else el('items').textContent = '等待商品来源'
  if (record && detail?.spec) render({ root: el('detail'), view: detail, links: details, preview: true })
  else el('detail').textContent = '请选择一件商品。'
  el('formula').textContent = canRun
    ? approved.plan.terms
        .map(
          ({ key, factor }) =>
            source.contract.fields[key] + ' ' + record[key] + (factor === 1 ? '' : ' × ' + factor),
        )
        .join(' ＋ ')
    : '包裹重量由净重和全部包装重量计算'
  el('weight').textContent = canRun ? '包裹总重 ' + weight + ' kg' : ''
  if (target?.entry.ref !== formRef) {
    formRef = target?.entry.ref
    controls.clear()
    el('options').replaceChildren()
    for (const f of fields) {
      const control = scalarControl(target.spec.input, f.name)
      control.setAttribute('aria-label', f.title)
      control.oninput = () => client.clear()
      const label = document.createElement('label')
      label.textContent = f.title
      label.append(control)
      el('options').append(label)
      controls.set(f.name, control)
    }
    el('options').append(button)
  }
  button.disabled = !canRun || status === 'loading'
  button.textContent = status === 'loading' ? '正在试算…' : following ? '重新试算' : '试算并跟随商品'
  if (status === 'ready') renderOutput(el('result'), result, { output: target.spec.output })
  else
    el('result').textContent = !target
      ? '等待运费服务'
      : !canRun
        ? '等待商品选择'
        : status === 'loading'
          ? '正在读取报价…'
          : status === 'failed'
            ? '试算失败，请核对输入。'
            : '请选择配送方式和保价选项。'
}
el('options').onsubmit = event => {
  event.preventDefault()
  if (!latest?.canRun || button.disabled) return
  void client.run(readForm(latest.target.spec.input, controls))
}
window.addEventListener('pagehide', () => client.close(), { once: true })
