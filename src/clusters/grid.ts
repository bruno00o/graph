export class CellGrid {
  #mask = 0
  #cellX: Int32Array = new Int32Array(0)
  #cellY: Int32Array = new Int32Array(0)
  #used: Uint8Array = new Uint8Array(0)
  head: Int32Array = new Int32Array(0)
  next: Int32Array = new Int32Array(0)

  reset(points: number, indices: number = points): void {
    let size = 16
    while (size < points * 4) size *= 2
    if (this.#cellX.length < size) {
      this.#cellX = new Int32Array(size)
      this.#cellY = new Int32Array(size)
      this.#used = new Uint8Array(size)
      this.head = new Int32Array(size)
    } else {
      this.#used.fill(0, 0, size)
    }
    this.#mask = size - 1
    if (this.next.length < indices) {
      this.next = new Int32Array(Math.max(indices, this.next.length * 2))
    }
  }

  #slot(cx: number, cy: number): number {
    const hash = Math.imul(cx, 0x27d4eb2d) ^ Math.imul(cy, 0x165667b1)
    return (hash ^ (hash >>> 15)) & this.#mask
  }

  find(x: number, y: number): number {
    const cx = x | 0
    const cy = y | 0
    let slot = this.#slot(cx, cy)
    while (this.#used[slot] === 1) {
      if (this.#cellX[slot] === cx && this.#cellY[slot] === cy) return slot
      slot = (slot + 1) & this.#mask
    }
    return -1
  }

  add(x: number, y: number, point: number): void {
    const cx = x | 0
    const cy = y | 0
    let slot = this.#slot(cx, cy)
    while (this.#used[slot] === 1) {
      if (this.#cellX[slot] === cx && this.#cellY[slot] === cy) {
        this.next[point] = this.head[slot] ?? -1
        this.head[slot] = point
        return
      }
      slot = (slot + 1) & this.#mask
    }
    this.#used[slot] = 1
    this.#cellX[slot] = cx
    this.#cellY[slot] = cy
    this.next[point] = -1
    this.head[slot] = point
  }
}
