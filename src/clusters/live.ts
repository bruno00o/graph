import type { Key, LiveSource, SourceChange, SourceSubscription } from '../types'

type Listener<T> = (changes: ReadonlyArray<SourceChange<T>>) => void

export interface Slot<T> {
  value: T
  stamp: number
}

export class ClusterSource<T extends { readonly key: Key }> implements LiveSource<T> {
  readonly #items = new Map<Key, Slot<T>>()
  readonly #listeners = new Set<Listener<T>>()
  #stamp = 0
  #changes: SourceChange<T>[] = []
  #kept = 0
  #added = 0

  get size(): number {
    return this.#items.size
  }

  has(key: Key): boolean {
    return this.#items.has(key)
  }

  get(key: Key): T | undefined {
    return this.#items.get(key)?.value
  }

  subscribeChanges(
    callback: Listener<T>,
    options?: { includeInitialState?: boolean },
  ): SourceSubscription {
    this.#listeners.add(callback)
    if (options?.includeInitialState && this.#items.size > 0) {
      callback(
        Array.from(this.#items, ([key, slot]) => ({
          type: 'insert' as const,
          key,
          value: slot.value,
        })),
      )
    }
    return {
      unsubscribe: () => {
        this.#listeners.delete(callback)
      },
    }
  }

  begin(): void {
    this.#stamp++
    this.#changes = []
    this.#kept = 0
    this.#added = 0
  }

  find(key: Key): Slot<T> | undefined {
    return this.#items.get(key)
  }

  put(key: Key, slot: Slot<T> | undefined, value: T): void {
    if (slot === undefined) {
      this.#items.set(key, { value, stamp: this.#stamp })
      this.#changes.push({ type: 'insert', key, value })
      this.#added++
      return
    }
    if (slot.stamp !== this.#stamp) {
      slot.stamp = this.#stamp
      this.#kept++
    }
    if (slot.value !== value) {
      slot.value = value
      this.#changes.push({ type: 'update', key, value })
    }
  }

  commit(): number {
    const changes = this.#changes
    if (this.#items.size - this.#added > this.#kept) {
      for (const [key, slot] of this.#items) {
        if (slot.stamp === this.#stamp) continue
        this.#items.delete(key)
        changes.push({ type: 'delete', key, value: slot.value })
      }
    }
    this.#changes = []
    if (changes.length > 0) {
      for (const listener of [...this.#listeners]) listener(changes)
    }
    return changes.length
  }
}
