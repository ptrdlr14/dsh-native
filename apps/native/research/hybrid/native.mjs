import { runStudy } from '../study.mjs'

export async function launch(home, port, approved, interactive) {
  await runStudy(
    home,
    import.meta.dirname,
    interactive,
    {
      name: 'hybrid',
      desktop: true,
      local: { port, approved },
      files: { 'wire.mjs': 'research/hybrid/wire.mjs', 'session.mjs': 'research/hybrid/session.mjs' },
    },
    `
async function choose(key,label){
  const selector='id:choice-'+key
  for(let i=0;i<3;i++){
    await app.wait(240)
    if(!app.texts().includes(label))await app.press(selector)
    await app.wait(220)
    if(!app.texts().includes(label))continue
    await app.press(label)
    await app.wait(350)
    if(app.texts().includes(label))return
  }
  throw Error('Choice failed '+key)
}
await app.waitFor('id:product-A')
if(app.shows('id:quote'))throw Error('Form before selection')
await app.press('id:product-A')
await app.waitFor('包裹总重 3 kg')
await choose('speed','加急')
await choose('insured','否')
await app.press('id:quote')
await app.waitFor('20')
await shot('A')
await app.press('id:product-B')
await app.waitFor('包裹总重 4 kg')
await app.waitFor('23')
if(app.shows('20'))throw Error('Stale quote')
await shot('B')
await choose('speed','标准')
if(app.shows('23'))throw Error('Stale options')
await app.press('id:product-C')
await app.waitFor('包裹总重 1 kg')
await app.press('id:quote')
await app.waitFor('8')
await app.waitFor('3')
`,
  )
  console.log('OK AppKit selection, derived weight, follow, option change and zero packaging')
}
