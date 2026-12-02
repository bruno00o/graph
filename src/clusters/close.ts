import type { CellGrid } from './grid'

export interface Closeness {
  readonly apart: boolean
  readonly same: boolean
}

export function closeness(
  placed: Int32Array,
  x: Float64Array,
  y: Float64Array,
  reach: number,
  grid: CellGrid,
): Closeness {
  const count = placed.length
  grid.reset(count, x.length)
  const { head, next } = grid
  const limit = reach * reach
  let same = false
  for (let at = 0; at < count; at++) {
    const node = placed[at] ?? 0
    const px = x[node] ?? 0
    const py = y[node] ?? 0
    const cx = Math.floor(px / reach)
    const cy = Math.floor(py / reach)
    let duplicate = false
    for (let dy = -1; dy <= 1 && !duplicate; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const slot = grid.find(cx + dx, cy + dy)
        if (slot < 0) continue
        let other = head[slot] ?? -1
        while (other >= 0) {
          const ox = (x[other] ?? 0) - px
          const oy = (y[other] ?? 0) - py
          const distance = ox * ox + oy * oy
          if (distance === 0) {
            duplicate = true
            same = true
            break
          }
          if (distance <= limit) return { apart: true, same }
          other = next[other] ?? -1
        }
        if (duplicate) break
      }
    }
    if (!duplicate) grid.add(cx, cy, node)
  }
  return { apart: false, same }
}
