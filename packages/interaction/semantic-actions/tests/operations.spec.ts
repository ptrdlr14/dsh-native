import { expect, it, vi } from 'vitest'
import { OperationSlot, SampleSeries, ControlLease } from '../src/runtime.ts'

it('releases once on grant withdrawal and never lets a late completion release the new owner', () => {
  const slot = new OperationSlot()
  const a = new AbortController()
  const b = new AbortController()
  const events: string[] = []
  const worker = slot.start(a.signal, 2, (state) => {
    events.push(state.phase)
  })
  if (!worker) throw new Error('not started')
  expect(slot.start(b.signal, 1, () => {})).toBeUndefined()
  expect(slot.owns(b.signal)).toBe(false)
  expect(worker.advance()).toBe(true)
  expect(slot.state?.step).toBe(1)
  a.abort()
  expect(worker.signal.aborted).toBe(true)
  expect(slot.owns(a.signal)).toBe(false)
  const next = slot.start(b.signal, 1, (state) => {
    events.push(state.phase)
  })
  if (!next) throw new Error('not released')
  expect(next.id).not.toBe(worker.id)
  expect(worker.advance()).toBe(false)
  worker.finish('completed')
  expect(slot.owns(b.signal)).toBe(true)
  next.advance()
  next.finish('completed')
  b.abort()
  expect(events).toEqual(['cancelled', 'completed'])
})

it('expires exclusive leases and ignores callbacks from a previous holder', () => {
  vi.useFakeTimers()
  try {
    const lease = new ControlLease()
    const a = new AbortController()
    const b = new AbortController()
    const ended = vi.fn()
    const release = lease.acquire(a.signal, 20, ended)
    expect(lease.acquire(b.signal, 20, ended)).toBeUndefined()
    vi.advanceTimersByTime(20)
    lease.acquire(b.signal, 20, ended)
    release?.()
    a.abort()
    expect(lease.owns(b.signal)).toBe(true)
    b.abort()
    expect(ended).toHaveBeenCalledTimes(2)
    expect(lease.occupied).toBe(false)
  } finally { vi.useRealTimers() }
})

it('coalesces fast measurements, reports data loss and cancels the final timer', () => {
  vi.useFakeTimers()
  try {
    const notify = vi.fn()
    const series = new SampleSeries<number>(16, 50, notify)
    for (let i = 1; i <= 1000; i++) series.push(i)
    vi.advanceTimersByTime(50)
    expect(notify).toHaveBeenCalledOnce()
    expect(series.read().missed).toBe(984)
    expect(series.read(998).samples.map(v => v.value)).toEqual([999, 1000])
    series.push(1001)
    series.close()
    vi.advanceTimersByTime(100)
    expect(notify).toHaveBeenCalledOnce()
  } finally { vi.useRealTimers() }
})
