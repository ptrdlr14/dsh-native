/** Sum base-ten scaled terms without rounding intermediate products.
 * @param terms - finite decimal readings and exact powers of ten.
 * @returns the sum converted once to a finite JS number.
 */
export function decimalSum(terms: readonly { value: number; factor: number }[]): number {
  let total = 0n
  let scale = 0
  for (const { value, factor } of terms) {
    const shift = [0.001, 0.01, 0.1, 1, 10, 100, 1000].indexOf(factor)
    if (shift < 0 || !Number.isFinite(value)) throw new RangeError('invalid decimal term')
    const [mantissa = '', exponent = '0'] = String(value).split('e')
    const decimals = mantissa.split('.')[1]?.length ?? 0
    const power = Number(exponent) - decimals + shift - 3
    const base = Math.min(scale, power)
    total = total * 10n ** BigInt(scale - base)
      + BigInt(mantissa.replace('.', '')) * 10n ** BigInt(power - base)
    scale = base
  }
  const result = Number(String(total) + 'e' + String(scale))
  if (!Number.isFinite(result) || (result === 0 && total !== 0n)) throw new RangeError('decimal out of range')
  return result
}

/** A coalescing read queue for one placement. Writes must not use this policy. */
export interface ReadQueue<T> {
  run(key: string, read: () => Promise<T>): Promise<T | undefined>
  clear(): void
  close(): void
}

/** Keep at most two outstanding reads and one latest pending selection.
 * @param timeout - maximum caller wait in milliseconds, including time queued.
 * @returns a local queue. An abandoned provider still occupies its slot until it settles.
 */
export function createReadQueue<T>(timeout = 15000): ReadQueue<T> {
  interface Job {
    key: string
    read: () => Promise<T>
    promise: Promise<T | undefined>
    resolve: (value: T | undefined) => void
    reject: (error: unknown) => void
    timer?: ReturnType<typeof setTimeout>
  }
  let latest: Job | undefined
  let waiting: Job | undefined
  let active = 0
  let closed = false
  function finish(job: Job, done: () => void) {
    if (job !== latest) return
    if (job.timer !== undefined) clearTimeout(job.timer)
    if (waiting === job) waiting = undefined
    latest = undefined
    done()
  }
  function clear() {
    const old = latest
    if (old) finish(old, () => { old.resolve(undefined) })
  }
  async function pump() {
    if (active >= 2 || !waiting || closed) return
    const job = waiting
    waiting = undefined
    active++
    try {
      const value = await job.read()
      finish(job, () => { job.resolve(value) })
    } catch (error) {
      finish(job, () => { job.reject(error) })
    } finally {
      active--
      void pump()
    }
  }
  return {
    clear,
    close() { closed = true; clear() },
    run(key, read) {
      if (closed) return Promise.reject(Error('retired'))
      if (latest?.key === key) return latest.promise
      clear()
      let resolve!: Job['resolve']
      let reject!: Job['reject']
      const promise = new Promise<T | undefined>((accept, fail) => { resolve = accept; reject = fail })
      const job: Job = { key, read, promise, resolve, reject }
      latest = waiting = job
      job.timer = setTimeout(() => {
        finish(job, () => { reject(Error('timeout')) })
      }, timeout)
      void pump()
      return promise
    },
  }
}

/** A decimal sum over fields of one selected collection row. */
export interface RecordBinding {
  readonly source: string
  readonly field: string
  readonly terms: readonly { readonly key: string; readonly factor: number }[]
  readonly manual: readonly string[]
  readonly signature: string
  readonly trigger: 'manual' | 'follow'
}

/** Resolve a numeric form argument only from the selected record.
 * @param rule - validated binding for this occurrence.
 * @param record - current authorized row.
 * @returns the converted number. Throws on missing or nonnumeric operands.
 */
export function projectRecord(rule: RecordBinding, record: Readonly<Record<string, unknown>>): number {
  return decimalSum(rule.terms.map(({ key, factor }) => {
    const value = Object.hasOwn(record, key) ? record[key] : undefined
    if (typeof value !== 'number') throw new TypeError('missing operand')
    return { value, factor }
  }))
}
