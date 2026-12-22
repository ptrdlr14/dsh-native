/** Latest-value sampling. Keep bounded history and at most one pending notification. */
export class SampleSeries<T> {
  private readonly buffer: { sequence: number; elapsedMs: number; value: T }[] = []
  private sequence = 0
  private readonly origin = performance.now()
  private timer?: ReturnType<typeof setTimeout> | undefined
  private closed = false

  constructor(private readonly capacity: number, private readonly intervalMs: number, private readonly notify: () => void) {
    if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 4096 ||
      !Number.isSafeInteger(intervalMs) || intervalMs < 1 || intervalMs > 60000) throw new RangeError('Invalid sample window')
  }

  /** Record one detached measurement.
   * @param value - sample at the current monotonic time.
   * @returns the sample sequence, independent of configuration revision.
   */
  push(value: T): number {
    if (this.closed) throw new Error('closed')
    const sample = structuredClone(value)
    this.buffer.push({ sequence: ++this.sequence, elapsedMs: performance.now() - this.origin, value: sample })
    if (this.buffer.length > this.capacity) this.buffer.shift()
    this.timer ??= setTimeout(() => { this.flush() }, this.intervalMs)
    return this.sequence
  }

  /** Deliver a pending notification before a terminal transition. */
  flush(): void {
    if (!this.timer) return
    clearTimeout(this.timer)
    this.timer = undefined
    this.notify()
  }

  /** Read a bounded snapshot, reporting gaps to slow readers.
   * @param after - last processed sequence within the current binding.
   * @returns new samples plus any missing prefix count.
   */
  read(after = 0): { sequence: number; missed: number; samples: { sequence: number; elapsedMs: number; value: T }[] } {
    if (!Number.isSafeInteger(after) || after < 0 || after > this.sequence) throw new RangeError('Invalid cursor')
    return { sequence: this.sequence, missed: Math.max(0, this.sequence - this.buffer.length - after),
      samples: structuredClone(this.buffer.filter(v => v.sequence > after)) }
  }

  /** Cancel the timer and discard the history when the provider retires. */
  close(): void {
    this.closed = true
    clearTimeout(this.timer)
    this.timer = undefined
    this.buffer.length = 0
  }
}
