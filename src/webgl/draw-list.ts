import type { Slices } from './mark-slices'

const few = 16
const share = 4

export class DrawList implements Slices {
  #marks: Uint16Array = new Uint16Array(0)
  #listed: Uint16Array = new Uint16Array(0)
  #list: Uint32Array = new Uint32Array(0)
  #length = 0
  #whole = true
  #ordered = false
  #changed = false
  #filled = 0
  #end = 0
  #living = 0
  readonly #counts: number[] = []
  readonly #starts: number[] = []
  readonly #sizes: number[] = []
  readonly #added: number[] = []

  first(slot: number): number {
    return this.#whole ? 0 : (this.#starts[slot] ?? 0)
  }

  count(slot: number): number {
    if ((this.#counts[slot] ?? 0) === 0) return 0
    return this.#whole ? this.#end : (this.#sizes[slot] ?? 0)
  }

  reserve(capacity: number): void {
    if (capacity <= this.#marks.length) return
    const marks = new Uint16Array(capacity)
    marks.set(this.#marks)
    this.#marks = marks
    if (!this.#whole && !this.#ordered) this.#widen()
  }

  set(index: number, slot: number): boolean {
    const next = slot + 1
    const before = this.#marks[index]
    if (before === undefined || before === next) return false
    this.#marks[index] = next
    this.#changed = true
    if (before > 0) this.#add(before - 1, -1)
    if (next === 0) return true
    this.#add(slot, 1)
    if (index >= this.#end) this.#end = index + 1
    if (this.#whole || this.#ordered || this.#added.length > few) return true
    if (this.#listed[index] !== next) this.#added.push(index)
    return true
  }

  settle(): Uint32Array | null {
    if (!this.#changed) return null
    this.#changed = false
    const living = this.#living
    let marks = 0
    for (const count of this.#counts) if (count > 0) marks++
    const extra = marks * this.#end - living
    if (this.#whole) return extra * share > living ? this.#sort() : this.#fill()
    if (extra * share * 2 <= living) {
      this.#whole = true
      this.#filled = 0
      this.#added.length = 0
      this.#list = new Uint32Array(0)
      this.#listed = new Uint16Array(0)
      return this.#fill()
    }
    const more = this.#added.length
    if (more > few || (this.#length + more - living) * share > living) return this.#sort()
    let moved = false
    for (const index of this.#added) if (this.#insert(index)) moved = true
    this.#added.length = 0
    return moved ? this.#list.subarray(0, this.#length) : null
  }

  follow(order: Uint32Array, fresh: boolean): Uint32Array | null {
    if (!fresh && !this.#changed) return null
    this.#changed = false
    this.#whole = false
    this.#ordered = true
    this.#added.length = 0
    this.#listed = new Uint16Array(0)
    if (this.#list.length < this.#marks.length) this.#list = new Uint32Array(this.#marks.length)
    const next = this.#place()
    const list = this.#list
    const marks = this.#marks
    for (const index of order) {
      const mark = marks[index] ?? 0
      if (mark === 0) continue
      const at = next[mark - 1] ?? 0
      list[at] = index
      next[mark - 1] = at + 1
    }
    return list.subarray(0, this.#length)
  }

  #add(slot: number, by: number): void {
    while (this.#counts.length <= slot) this.#counts.push(0)
    this.#counts[slot] = (this.#counts[slot] ?? 0) + by
    this.#living += by
  }

  #widen(): void {
    const list = new Uint32Array(this.#marks.length)
    list.set(this.#list.subarray(0, this.#length))
    this.#list = list
    const listed = new Uint16Array(this.#marks.length)
    listed.set(this.#listed)
    this.#listed = listed
  }

  #fill(): Uint32Array | null {
    if (this.#end <= this.#filled) return null
    this.#filled = this.#marks.length
    const values = new Uint32Array(this.#filled)
    for (let index = 0; index < values.length; index++) values[index] = index
    return values
  }

  #place(): number[] {
    let at = 0
    for (let slot = 0; slot < this.#counts.length; slot++) {
      const count = this.#counts[slot] ?? 0
      this.#starts[slot] = at
      this.#sizes[slot] = count
      at += count
    }
    this.#length = at
    return this.#starts.slice()
  }

  #sort(): Uint32Array {
    this.#whole = false
    this.#added.length = 0
    if (this.#list.length < this.#marks.length) this.#widen()
    const next = this.#place()
    const list = this.#list
    const listed = this.#listed
    const marks = this.#marks
    let end = 0
    for (let index = 0; index < marks.length; index++) {
      const mark = marks[index] ?? 0
      listed[index] = mark
      if (mark === 0) continue
      const at = next[mark - 1] ?? 0
      list[at] = index
      next[mark - 1] = at + 1
      end = index + 1
    }
    this.#end = end
    return list.subarray(0, this.#length)
  }

  #insert(index: number): boolean {
    const mark = this.#marks[index] ?? 0
    const before = this.#listed[index] ?? 0
    if (mark === 0 || mark === before) return false
    if (before > 0) this.#shift(before - 1, this.#find(before - 1, index), -1)
    while (this.#starts.length < mark) {
      this.#starts.push(this.#length)
      this.#sizes.push(0)
    }
    const at = this.#find(mark - 1, index)
    this.#shift(mark - 1, at, 1)
    this.#list[at] = index
    this.#listed[index] = mark
    return true
  }

  #shift(slot: number, at: number, by: 1 | -1): void {
    if (by > 0) this.#list.copyWithin(at + 1, at, this.#length)
    else this.#list.copyWithin(at, at + 1, this.#length)
    this.#length += by
    this.#sizes[slot] = (this.#sizes[slot] ?? 0) + by
    for (let later = slot + 1; later < this.#starts.length; later++) {
      this.#starts[later] = (this.#starts[later] ?? 0) + by
    }
  }

  #find(slot: number, index: number): number {
    let low = this.#starts[slot] ?? 0
    let high = low + (this.#sizes[slot] ?? 0)
    while (low < high) {
      const middle = (low + high) >> 1
      if ((this.#list[middle] ?? 0) < index) low = middle + 1
      else high = middle
    }
    return low
  }
}
