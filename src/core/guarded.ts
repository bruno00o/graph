import type { Accessor, AggregateEdge } from '../types'
import { reportReading } from './report'

type AnyRead = Accessor<never, unknown>

let batch = 0

export function startBatch(): void {
  batch++
}

function aggregateIdOf(item: object): string | null {
  if (!Object.isFrozen(item)) return null
  try {
    const { id, forward, backward } = item as Partial<AggregateEdge>
    return typeof id === 'string' && forward && backward ? id : null
  } catch {
    return null
  }
}

function identityOf(item: unknown): unknown {
  return typeof item === 'object' && item !== null ? (aggregateIdOf(item) ?? item) : item
}

class Failures {
  #batch = -1
  #items: WeakSet<object> | null = null
  #values: Set<unknown> | null = null

  add(item: unknown, error: unknown): void {
    if (!this.#remember(identityOf(item)) || this.#batch === batch) return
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
const failed = new WeakMap<object, Failures>()

export function failedOn(read: object, item: unknown, error: unknown): void {
  let failures = failed.get(read)
  if (!failures) {
    failures = new Failures()
    failed.set(read, failures)
  }
  failures.add(item, error)
}

export function guarded<T, V>(read: Accessor<T, V>): Accessor<T, V> {
  const known = guards.get(read)
  if (known) return known as Accessor<T, V>
  const safe = (item: T): V => {
    try {
      return read(item)
    } catch (error) {
      failedOn(read, item, error)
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
