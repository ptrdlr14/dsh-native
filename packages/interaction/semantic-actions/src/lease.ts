/** One resource's exclusive writer. Readers never acquire the lease. */
export class ControlLease {
  private current?: { owner: AbortSignal; release: () => void } | undefined

  /** Check for an exclusive writer without revealing the owner.
   * @returns whether a writer currently holds the resource.
   */
  get occupied(): boolean { return !!this.current }

  /** Check an existing binding without disclosing its identity.
   * @param owner - connection or operation lifetime.
   * @returns true only for the active owner.
   */
  owns(owner: AbortSignal): boolean {
    return !owner.aborted && this.current?.owner === owner
  }

  /** Acquire once and release on expiry, explicit disposal or withdrawal.
   * @param owner - binding lifetime supplied by the host.
   * @param duration - maximum time in milliseconds.
   * @param ended - called synchronously after release.
   * @returns a release function scoped to this acquisition or undefined if busy.
   */
  acquire(owner: AbortSignal, duration: number, ended: () => void): (() => void) | undefined {
    if (owner.aborted || this.current || !Number.isSafeInteger(duration) || duration < 1 || duration > 2147483647) return
    const release = () => {
      if (this.current?.release !== release) return
      this.current = undefined
      clearTimeout(timer)
      owner.removeEventListener('abort', release)
      ended()
    }
    const timer = setTimeout(release, duration)
    timer.unref()
    this.current = { owner, release }
    owner.addEventListener('abort', release, { once: true })
    return release
  }
}
