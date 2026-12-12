import { type TimeFilter, TimeSpans, timeKey } from './time-range'

const rebuildShare = 8
const fullShare = 4

function lowerBound(values: Float64Array, value: number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((values[middle] ?? 0) < value) low = middle + 1
    else high = middle
  }
  return low
}

function upperBound(values: Float64Array, value: number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((values[middle] ?? 0) <= value) low = middle + 1
    else high = middle
  }
  return low
}

function sameList(a: Float64Array | undefined, b: Float64Array | undefined): boolean {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  for (let at = 0; at < a.length; at++) if (!Object.is(a[at], b[at])) return false
  return true
}

export class MemberTimes {
  readonly #spans = new TimeSpans()
  #tracked: Uint8Array = new Uint8Array(0)
  #shown: Uint8Array = new Uint8Array(0)
  #size = 0
  #filter: TimeFilter | null = null
  #keys: Float64Array = new Float64Array(0)
  #owners: Int32Array = new Int32Array(0)
  #extra: number[] = []
  #built = false

  get size(): number {
    return this.#size
  }

  shown(index: number): boolean {
    return this.#tracked[index] !== 1 || this.#shown[index] === 1
  }

  track(index: number, value: unknown): void {
    this.#reserve(index + 1)
    const spans = this.#spans
    const was = this.#tracked[index] === 1
    const start = spans.start[index]
    const end = spans.end[index]
    const list = spans.list(index)
    spans.read(index, value)
    if (!was) {
      this.#tracked[index] = 1
      this.#size++
      this.#extra.push(index)
    } else if (
      !Object.is(start, spans.start[index]) ||
      !Object.is(end, spans.end[index]) ||
      !sameList(list, spans.list(index))
    ) {
      this.#extra.push(index)
    }
    this.#shown[index] = this.#visible(index) ? 1 : 0
  }

  forget(index: number): void {
    if (this.#tracked[index] !== 1) return
    this.#tracked[index] = 0
    this.#size--
    this.#spans.clear(index)
  }

  window(filter: TimeFilter | null, flip: (index: number) => void): void {
    const old = this.#filter
    if (filter === old) return
    this.#filter = filter
    if (this.#size === 0) return
    if (!old || !filter || old.fade !== filter.fade || old.point !== filter.point) {
      this.#checkAll(flip)
      return
    }
    if (!this.#built || this.#extra.length * rebuildShare > this.#keys.length) this.#build()
    const keys = this.#keys
    const owners = this.#owners
    const extra = this.#extra
    const startFrom = timeKey(old.start)
    const startTo = timeKey(filter.start)
    const ends = lowerBound(keys, Math.min(old.endKey, filter.endKey))
    const endsTo = upperBound(keys, Math.max(old.endKey, filter.endKey))
    const starts = lowerBound(keys, Math.min(startFrom, startTo))
    const startsTo = upperBound(keys, Math.max(startFrom, startTo))
    if (
      (endsTo - ends + startsTo - starts + extra.length) * fullShare >
      keys.length + extra.length
    ) {
      this.#checkAll(flip)
      return
    }
    for (let at = ends; at < endsTo; at++) this.#check(owners[at] ?? 0, flip)
    for (let at = starts; at < startsTo; at++) this.#check(owners[at] ?? 0, flip)
    for (const index of extra) this.#check(index, flip)
  }

  #check(index: number, flip: (index: number) => void): void {
    if (this.#tracked[index] !== 1) return
    const shown = this.#visible(index) ? 1 : 0
    if (shown === this.#shown[index]) return
    this.#shown[index] = shown
    flip(index)
  }

  #checkAll(flip: (index: number) => void): void {
    const tracked = this.#tracked
    for (let index = 0; index < tracked.length; index++) {
      if (tracked[index] === 1) this.#check(index, flip)
    }
  }

  #visible(index: number): boolean {
    const filter = this.#filter
    return !filter || this.#spans.opacity(index, filter) > 0
  }

  #build(): void {
    const spans = this.#spans
    const tracked = this.#tracked
    let count = 0
    for (let index = 0; index < tracked.length; index++) {
      if (tracked[index] === 1 && spans.timed(index)) count += spans.list(index)?.length ?? 2
    }
    const keys = new Float64Array(count)
    const owners = new Int32Array(count)
    let at = 0
    for (let index = 0; index < tracked.length; index++) {
      if (tracked[index] !== 1 || !spans.timed(index)) continue
      const list = spans.list(index)
      if (list) {
        for (const bound of list) {
          keys[at] = timeKey(bound)
          owners[at++] = index
        }
      } else {
        keys[at] = timeKey(spans.start[index] ?? Number.NEGATIVE_INFINITY)
        owners[at++] = index
        keys[at] = timeKey(spans.end[index] ?? Number.POSITIVE_INFINITY)
        owners[at++] = index
      }
    }
    const sorted = keys.slice().sort()
    const placed = new Int32Array(count)
    const sortedOwners = new Int32Array(count)
    for (let entry = 0; entry < count; entry++) {
      const first = lowerBound(sorted, keys[entry] ?? 0)
      sortedOwners[first + (placed[first] ?? 0)] = owners[entry] ?? 0
      placed[first] = (placed[first] ?? 0) + 1
    }
    this.#keys = sorted
    this.#owners = sortedOwners
    this.#extra = []
    this.#built = true
  }

  #reserve(length: number): void {
    if (this.#tracked.length >= length) return
    const capacity = Math.max(64, this.#tracked.length * 2, length)
    const tracked = new Uint8Array(capacity)
    tracked.set(this.#tracked)
    const shown = new Uint8Array(capacity)
    shown.set(this.#shown)
    this.#tracked = tracked
    this.#shown = shown
    this.#spans.reserve(capacity)
  }
}
