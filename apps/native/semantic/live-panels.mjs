import { el, button } from './elements.mjs'
import { fields } from '../workspace/resources.mjs'
import { renderOutput, scalarControl, readForm } from '../workspace/actions.mjs'

import { projectRecord, createReadQueue } from './views.mjs'
function renderForm(root, view, preview, perform, rule, local, record) {
  let derived
  if (rule) {
    try {
      derived = projectRecord(rule, record)
    } catch {
      local.boundReads?.clear()
      local.follow = false
      root.append(el('p', 'empty', '等待有效的记录字段'))
      return
    }
    const identity = JSON.stringify([rule, view.entry.ref, view.contract.target])
    if (local.identity !== identity) {
      local.boundReads?.close()
      local.boundReads = createReadQueue()
      local.follow = false
      local.values = new Map()
      local.identity = identity
    }
    root.append(
      el(
        'p',
        '',
        rule.field +
          ' = ' +
          rule.terms.map(t => t.key + (t.factor === 1 ? '' : ' × ' + t.factor)).join(' + ') +
          ' = ' +
          derived +
          (rule.trigger === 'follow' ? ' · 首次读取后跟随选择' : ''),
      ),
    )
  }
  const { input, fields: labels, controls: descriptions } = view.spec
  const form = el('form', 'live-form')
  const output = el('div', 'live-result')
  const controls = new Map()
  for (const key of Object.keys(input.properties)) {
    if (key === rule?.field) continue
    const control = scalarControl(input, key)
    if (!control) {
      root.append(el('p', 'empty', '该参数需要更高版本的客户端'))
      return
    }
    const title = descriptions?.find(item => item.name === key)?.title ?? labels[key] ?? key
    const label = el('label', '', title)
    control.setAttribute('aria-label', title)
    control.disabled = preview
    if (rule && local.values.has(key)) control.value = local.values.get(key)
    control.oninput = () => {
      if (rule) {
        local.values.set(key, control.value)
        local.follow = false
        local.boundReads.clear()
      }
      output.replaceChildren()
    }
    controls.set(key, control)
    label.append(control)
    form.append(label)
  }
  const run = el('button', 'primary', preview ? '预览不可执行' : '执行读取')
  run.type = 'submit'
  output.setAttribute('aria-live', 'polite')
  run.disabled = preview || !view.contract.target
  form.append(run)
  form.onsubmit = async event => {
    event.preventDefault()
    if (!form.isConnected || run.disabled) return
    const args = readForm(input, controls)
    if (rule) args[rule.field] = derived
    for (const control of controls.values()) control.disabled = true
    run.disabled = true
    output.textContent = '正在读取…'
    try {
      const value = rule
        ? await local.boundReads.run(JSON.stringify([record, args]), () => {
            if (!form.isConnected) throw Error('retired')
            return perform(args)
          })
        : await perform(args)
      if (form.isConnected && value !== undefined) {
        if (rule) local.follow = rule.trigger === 'follow'
        renderOutput(output, value, { fields: labels, output: view.spec.output })
      }
    } catch {
      if (form.isConnected && rule) local.follow = false
      if (form.isConnected) output.textContent = '读取失败，请检查输入或重新发现服务。'
    } finally {
      run.disabled = false
      for (const control of controls.values()) control.disabled = false
    }
  }
  root.append(form, output)
  if (rule && !preview && local.follow) form.requestSubmit()
}

// The same key may occur in distinct collections. Resolve each selection
// inside its current binding and owning layout occurrence.
export function render({ root, head, view, links, choose, read, preview, retry, perform, rule, local }) {
  if (view.spec.renderer === 'form.v1')
    return renderForm(root, view, preview, perform, rule, local, links.inputs?.record)
  const { resource, fields: labels, relations } = view.contract
  if (view.spec.renderer === 'record.v1' && !links.linked) {
    root.append(el('p', 'empty', '请在编辑组合中选择要跟随的列表。'))
    return
  }
  if (links.feed?.status === 'unavailable') {
    root.append(button('数据已中断，重新订阅', retry))
    return
  }
  if (links.feed?.status !== 'ready') {
    root.append(el('p', 'empty', '正在获取初始快照…'))
    return
  }
  if (view.spec.renderer === 'collection.v1') {
    head.append(el('small', 'live-count', '● 实时 · ' + links.rows.length + ' 条'))
    if (!links.rows.length) root.append(el('p', 'empty', '当前集合为空'))
    for (const row of links.rows) {
      const name = row[resource.label] ?? row[resource.key]
      const b = button('', () => choose(row), name)
      b.className = 'record-choice'
      b.setAttribute('aria-pressed', String(links.record === row))
      b.append(el('b', '', name), el('small', '', row[resource.key]))
      root.append(b)
    }
    return
  }
  if (!links.record) {
    root.append(el('p', 'empty', '请在关联列表中选择一条记录。'))
    return
  }
  root.append(fields(links.record, labels))
  if (preview) return
  const result = el('div')
  let serial = 0
  for (const edge of relations) {
    const b = button(edge.title + ' →', async () => {
      if (!root.isConnected) return
      const id = ++serial
      b.disabled = true
      result.replaceChildren(el('small', '', '读取中…'))
      try {
        const { value, labels } = await read(edge)
        if (root.isConnected && id === serial) result.replaceChildren(fields(value, labels))
      } catch {
        if (root.isConnected && id === serial)
          result.replaceChildren(el('small', '', '关联已变化或不可用，请重新选择。'))
      } finally {
        b.disabled = false
      }
    })
    b.className = 'relation'
    root.append(b)
  }
  root.append(result)
}
