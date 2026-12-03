import type { ClusterJob, ClusterResult } from './job'
import ClusterWorker from './worker?worker&inline'

interface Waiting {
  readonly id: number
  readonly done: (result: ClusterResult) => void
  readonly fail: () => void
}

const rest = 10_000

function spawn(): Worker | null {
  if (typeof Worker === 'undefined') return null
  try {
    return new ClusterWorker({ name: 'graph-clusters' })
  } catch {
    return null
  }
}

export class ClusterWorkers {
  #worker: Worker | null = null
  #broken = false
  #waiting: Waiting | null = null
  #id = 0
  #timer: ReturnType<typeof setTimeout> | undefined

  run(job: ClusterJob, done: (result: ClusterResult) => void, fail: () => void): boolean {
    if (this.#broken) return false
    clearTimeout(this.#timer)
    this.#timer = undefined
    let worker = this.#worker
    if (worker === null) {
      worker = spawn()
      if (worker === null) {
        this.#broken = true
        return false
      }
      worker.onmessage = (event: MessageEvent<{ id: number; result: ClusterResult }>) =>
        this.#answer(event.data.id, event.data.result)
      worker.onerror = (event) => {
        event.preventDefault()
        this.#fault()
      }
      this.#worker = worker
    }
    const id = ++this.#id
    this.#waiting = { id, done, fail }
    try {
      worker.postMessage({ id, job })
    } catch {
      this.#waiting = null
      this.#broken = true
      this.close()
      return false
    }
    return true
  }

  #answer(id: number, result: ClusterResult): void {
    const waiting = this.#waiting
    if (waiting === null || waiting.id !== id) return
    this.#waiting = null
    this.#timer = setTimeout(() => this.close(), rest)
    waiting.done(result)
  }

  #fault(): void {
    this.#broken = true
    const waiting = this.#waiting
    this.close()
    waiting?.fail()
  }

  cancel(): void {
    if (this.#waiting === null) return
    this.close()
  }

  close(): void {
    clearTimeout(this.#timer)
    this.#timer = undefined
    this.#waiting = null
    this.#worker?.terminate()
    this.#worker = null
  }
}
