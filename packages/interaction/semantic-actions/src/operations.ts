import { randomUUID } from 'node:crypto'

/** Public progress contains no connection reference or owner identifier. */
export interface OperationState {
  readonly id: string
  readonly phase: 'running' | 'completed' | 'cancelled' | 'failed'
  readonly startedAt: number
  readonly finishedAt?: number
  readonly step: number
  readonly total: number
}

/** Only the worker receives this handle. */
export interface OperationWorker {
  readonly id: string
  readonly signal: AbortSignal
  finish(phase: 'completed' | 'cancelled' | 'failed'): void
  advance(): boolean
}

interface Active {
  owner: AbortSignal
  controller: AbortController
  detach: () => void
}

/** One exclusive, cancellable operation on one resource. The caller owns its grant lifetime. */
export class OperationSlot {
  private active?: Active | undefined
  private status?: OperationState | undefined

  /** Read the latest detached state for a resource projection. */
  get state(): OperationState | undefined {
    return this.status && { ...this.status }
  }

  /** Acquire the resource until completion, cancellation, or synchronous grant withdrawal.
   * @param owner - the binding lifetime belonging to the initiating session.
   * @param total - number of planned steps.
   * @param ended - synchronous notification after releasing the resource.
   * @returns a worker handle or undefined if already in use.
   */
  start(
    owner: AbortSignal,
    total: number,
    ended: (state: OperationState) => void,
  ): OperationWorker | undefined {
    if (this.active || owner.aborted || !Number.isSafeInteger(total) || total < 1) return
    const controller = new AbortController()
    const id = randomUUID()
    const finish = (phase: 'completed' | 'cancelled' | 'failed'): void => {
      if (this.active?.controller !== controller || !this.status) return
      this.active.detach()
      this.active = undefined
      this.status = { ...this.status, phase, finishedAt: Date.now() }
      controller.abort()
      ended({ ...this.status })
    }
    const cancel = () => {
      finish('cancelled')
    }
    owner.addEventListener('abort', cancel, { once: true })
    this.active = {
      owner,
      controller,
      detach: () => {
        owner.removeEventListener('abort', cancel)
      },
    }
    this.status = { id, phase: 'running', startedAt: Date.now(), step: 0, total }
    return {
      id,
      signal: controller.signal,
      finish,
      advance: () => {
        if (this.active?.controller !== controller || !this.status || this.status.step >= total)
          return false
        this.status = { ...this.status, step: this.status.step + 1 }
        return true
      },
    }
  }

  /** Check whether the caller owns the current operation.
   * @param owner - exact initiating grant.
   * @returns whether owner cancellation is available.
   */
  owns(owner: AbortSignal): boolean {
    return this.active?.owner === owner
  }
}
