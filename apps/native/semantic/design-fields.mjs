// Aliases live for one projection. Source objects never leave the host.
export function designFields() {
  const aliases = new Map()
  let inputs = 0,
    outputs = 0
  function describe(source, side, properties, fallback) {
    return Object.entries(properties ?? {}).flatMap(([key, field]) => {
      if (!['string', 'number', 'integer', 'boolean'].includes(field.type)) return []
      const id = side === 'input' ? 'I' + ++inputs : 'O' + ++outputs
      const semantic = field.description ?? fallback
      aliases.set(id, {
        source,
        view: source.view,
        side,
        key,
        type: field.type,
        semantic,
        path: source.method + '.' + side + '.' + key,
      })
      return [{ id, type: field.type, semantic, choices: field.enum }]
    })
  }
  function project(view, spec) {
    const side = spec.renderer === 'collection.v1' ? 'output' : 'input'
    const fields = side === 'input' ? spec.input?.properties : spec.rowFields
    return describe({ view }, side, fields).map(({ id, type, semantic, choices }) => ({
      field: id,
      type,
      meaning: semantic,
      ...(choices && { choices }),
    }))
  }
  return { aliases, describe, project }
}
