import { describe, expect, it } from 'vitest'
import { Remote, remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import { remoteSemantic } from '@deepseek-ai/dsh-typert-protocol/remote-info'

describe('Remote semantic data', () => {
  it('detaches and freezes nested annotations without changing method identity', () => {
    const hints = {
      title: 'Entry', implements: ['entry.read.v1'], fields: { key: 'Key' },
      selection: { from: '@demo/service#entries/list', collection: '', value: 'id', label: 'name', input: 'key' },
    }
    class Entries {
      @Remote({ name: 'read', semantic: hints })
      lookup(key: string) { return key }

      @Remote
      other() {}
    }
    hints.fields.key = 'Changed'
    const [entry, other] = remoteMethods(new Entries())
    if (!entry || !other) throw new Error('missing markers')
    expect(entry).toMatchObject({ method: 'lookup', exportName: 'read', semantic: { title: 'Entry', fields: { key: 'Key' } } })
    expect(Object.isFrozen(entry.semantic)).toBe(true)
    expect(Object.isFrozen(entry.semantic?.fields)).toBe(true)
    expect(Object.isFrozen(entry.semantic?.selection)).toBe(true)
    expect(Object.isFrozen(entry.semantic?.implements)).toBe(true)
    expect(other).not.toHaveProperty('semantic')
    expect(remoteMethods(new Entries())).toHaveLength(2)
  })

  it('freezes resource metadata and rejects invalid stream names or nonempty read inputs', () => {
    const resource = { kind: 'fixture.v1', collection: '', key: 'id', label: 'name', observe: 'watch' }
    expect(Object.isFrozen(remoteSemantic({ resource }).resource)).toBe(true)
    expect(() => remoteSemantic({ resource: { ...resource, observe: 'other/watch' } })).toThrow('resource.observe')
    expect(() => remoteSemantic({ resource }, new Set(['sessionId']))).toThrow('resource.inputs')
    expect(() => remoteSemantic({ resource: { ...resource, key: '' } })).toThrow('resource.key')
    expect(() => remoteSemantic({
      selection: { from: 'pkg#fixture/list', collection: '', value: 'id', input: 'id', label: 'name', relation: 'bad name' },
    })).toThrow('selection.relation')
  })

  it('rejects malformed or executable hints and unknown selection wires', () => {
    for (const value of [
      null, {}, { title: ' ' }, { fields: { bad: false } }, { fields: { constructor: 'x' } },
      { implements: ['x', 'x'] }, { implements: ['bad type'] }, { run: () => 'x' },
      { selection: { from: 'anonymous' } },
      { selection: { from: 'pkg#ns/list', input: 'missing', label: 'label', value: 'id', collection: '' } },
    ]) expect(() => remoteSemantic(value, new Set(['id']))).toThrow('invalid Remote semantic')
    expect(() => Remote({ semantic: { title: '' } })).toThrow('semantic.title')
    const getter = Object.defineProperty({}, 'title', { get() { throw new Error('evaluated') }, enumerable: true })
    expect(() => remoteSemantic(getter)).toThrow('invalid Remote semantic')
  })
})
