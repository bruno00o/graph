import type { Key } from '../types'

interface Entry {
  readonly key: string
  stamp: number
}

export class KeyCache {
  readonly #entries = new Map<Key, Map<Key, Entry>>()
  #stamp = 0
  #size = 0
  #used = 0

  begin(): void {
    this.#stamp++
    this.#used = 0
  }

  get(first: Key, second: Key, make: () => string): string {
    let inner = this.#entries.get(first)
    if (inner === undefined) {
      inner = new Map()
      this.#entries.set(first, inner)
    }
    let entry = inner.get(second)
    if (entry === undefined) {
      entry = { key: make(), stamp: this.#stamp }
      inner.set(second, entry)
      this.#size++
      this.#used++
    } else if (entry.stamp !== this.#stamp) {
      entry.stamp = this.#stamp
      this.#used++
    }
    return entry.key
  }

  end(): void {
    if (this.#size <= this.#used * 2 + 1024) return
    for (const [first, inner] of this.#entries) {
      for (const [second, entry] of inner) {
        if (entry.stamp === this.#stamp) continue
        inner.delete(second)
        this.#size--
      }
      if (inner.size === 0) this.#entries.delete(first)
    }
  }
}
