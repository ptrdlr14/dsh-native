import { writeFileSync, existsSync } from 'node:fs'
import { experiment } from './host.mjs'
import { scenarios, anonymize } from './cases.mjs'
import { model, parse } from './planner.mjs'

const [file, selection = 'all', count = '2'] = process.argv.slice(2)
if (!file || existsSync(file) || !['1', '2', '3'].includes(count))
  throw Error('Expected NEW_FILE [all|case] [1|2|3]')
await experiment(async ({ ctx, contract }) => {
  const ask = await model(ctx)
  const cases = scenarios(contract).filter(item =>
    selection === 'all'
      ? !item.name.startsWith('clarified-')
      : selection === 'clarified'
        ? item.name.startsWith('clarified-')
        : item.name === selection,
  )
  if (!cases.length) throw Error('No such scenario')
  for (let round = 1; round <= Number(count); round++)
    for (const { name, task } of cases) {
      const seed = round * 19777 + 5
      const { payload, mapping } = anonymize(task, seed)
      const inputs = Object.keys(mapping).filter(id => id.startsWith('I'))
      const outputs = Object.keys(mapping).filter(id => id.startsWith('O'))
      const start = performance.now()
      const record = { name, seed, model: 'selfhost/qwen', payload }
      try {
        let text
        try {
          text = await ask(payload)
        } catch {
          record.extraRequest = true
          text = await ask(payload)
        }
        try {
          record.plan = parse(text, inputs, outputs)
        } catch {
          record.error = 'invalid-response'
        }
      } catch (error) {
        console.warn('adapter', error.name, error.code ?? '-')
        record.error = error.name === 'TimeoutError' ? 'timeout' : 'provider-error'
      }
      record.ms = Math.round(performance.now() - start)
      writeFileSync(file, JSON.stringify(record) + '\n', { flag: 'a', mode: 0o600 })
      console.log(name, round, record.ms, record.error ?? JSON.stringify(record.plan))
    }
})
