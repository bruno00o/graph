import type { Accessor } from '../types'
import { reportReading } from './report'

type AnyRead = Accessor<never, unknown>

let batch = 0

export function startBatch(): void {
  batch++
}

class Failures {
  #batch = -1
  #items: WeakSet<object> | null = null
  #values: Set<unknown> | null = null

  add(item: unknown, error: unknown): void {
    if (!this.#remember(item) || this.#batch === batch) return
    this.#batch = batch
    reportReading(error)
  }

  #remember(item: unknown): boolean {
    if ((typeof item === 'object' && item !== null) || typeof item === 'function') {
      this.#items ??= new WeakSet()
      if (this.#items.has(item)) return false
      this.#items.add(item)
      return true
    }
    this.#values ??= new Set()
    if (this.#values.has(item)) return false
    this.#values.add(item)
    return true
  }
}

const guards = new WeakMap<AnyRead, AnyRead>()

export function guarded<T, V>(read: Accessor<T, V>): Accessor<T, V> {
  const known = guards.get(read)
  if (known) return known as Accessor<T, V>
  const failures = new Failures()
  const safe = (item: T): V => {
    try {
      return read(item)
    } catch (error) {
      failures.add(item, error)
      return undefined as V
    }
  }
  guards.set(read, safe)
  guards.set(safe, safe)
  return safe
}

export function guardedAccessor<T, V>(channel: string | Accessor<T, V>): Accessor<T, V> {
  if (typeof channel === 'function') return guarded(channel)
  const failures = new Failures()
  const safe = (item: T): V => {
    if (item === null || item === undefined) return undefined as V
    try {
      return (item as Record<string, unknown>)[channel] as V
    } catch (error) {
      failures.add(item, error)
      return undefined as V
    }
  }
  guards.set(safe, safe)
  return safe
}
