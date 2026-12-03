import type { Key, LiveSource, SourceChange, SourceSubscription } from '../types'

type Listener<T> = (changes: ReadonlyArray<SourceChange<T>>) => void

export class ClusterSource<T extends { readonly key: Key }> implements LiveSource<T> {
  readonly #items = new Map<Key, T>()
  readonly #listeners = new Set<Listener<T>>()

  get size(): number {
    return this.#items.size
  }

  has(key: Key): boolean {
    return this.#items.has(key)
  }

  get(key: Key): T | undefined {
    return this.#items.get(key)
  }

  subscribeChanges(
    callback: Listener<T>,
    options?: { includeInitialState?: boolean },
  ): SourceSubscription {
    this.#listeners.add(callback)
    if (options?.includeInitialState && this.#items.size > 0) {
      callback(Array.from(this.#items, ([key, value]) => ({ type: 'insert' as const, key, value })))
    }
    return {
      unsubscribe: () => {
        this.#listeners.delete(callback)
      },
    }
  }

  entries(): IterableIterator<[Key, T]> {
    return this.#items.entries()
  }

  apply(changes: ReadonlyArray<SourceChange<T>>): void {
    if (changes.length === 0) return
    const items = this.#items
    for (const change of changes) {
      if (change.type === 'delete') items.delete(change.key)
      else items.set(change.key, change.value)
    }
    for (const listener of [...this.#listeners]) listener(changes)
  }
}
