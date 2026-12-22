import { describe, expect, it } from 'vitest'
import { compileNumeric, createReadQueue, decimalSum, waitForRead } from '../src/views.ts'

describe('reviewed reads', () => {
  it('aligns decimal exponents before adding and rejects out of range conversions', () => {
    expect(decimalSum([{ value: 0.466, factor: 1 }, { value: 2534, factor: 0.001 }])).toBe(3)
    expect(decimalSum([{ value: 1e-7, factor: 100 }, { value: -0.00001, factor: 1 }])).toBe(0)
    for (const value of [Infinity, NaN, Number.MIN_VALUE]) {
      expect(() => decimalSum([{ value, factor: 0.001 }])).toThrow()
    }
  })

  it('keeps projection separate from method execution and blocks incomplete arguments', () => {
    const plan = compileNumeric(
      [{ inputs: { weight: true } }, { outputs: { net: true, wrap: true } }],
      { I: 'weight', N: 'net', W: 'wrap' },
      [{ to: 'I', terms: [{ from: 'N', factor: 1 }, { from: 'W', factor: 0.001 }] }],
    )
    expect(plan.orderFor(0)).toEqual([1, 0])
    expect(plan.evaluate({ net: 1 })).toEqual({})
    expect(plan.evaluate({ net: 1, wrap: 0 })).toEqual({ weight: 1 })
    expect(plan.evaluate({ net: 0.466, wrap: 2534 })).toEqual({ weight: 3 })
  })

  it('discards superseded work and keeps a bounded provider count', async () => {
    const queue = createReadQueue<number>()
    const pending = Promise.withResolvers<number>()
    const issued: number[] = []
    const calls = Array.from({ length: 17 }, (_, i) => queue.run(String(i), () => {
      issued.push(i)
      return pending.promise
    }))
    expect(issued).toEqual([0, 1])
    pending.resolve(20)
    expect(await Promise.all(calls)).toEqual([...Array.from({ length: 16 }, () => undefined), 20])
    expect(issued).toEqual([0, 1, 16])
    queue.close()
    await expect(queue.run('later', () => pending.promise)).rejects.toThrow('retired')
  })

  it('stops waiting even when the underlying read ignores withdrawal', async () => {
    const controller = new AbortController()
    const held = Promise.withResolvers<number>()
    const read = waitForRead(held.promise, controller.signal)
    controller.abort()
    await expect(read).rejects.toMatchObject({ name: 'AbortError' })
    held.reject(new Error('late'))
  })
})
