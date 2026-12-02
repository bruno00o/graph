import type { Working } from './graph'

export interface FoundCores {
  readonly core: Int32Array
  readonly max: number
}

export function coreNumbers(working: Working): FoundCores {
  const { count, head, to } = working
  const deg = new Int32Array(count)
  let top = 0
  for (let v = 0; v < count; v++) {
    const d = (head[v + 1] ?? 0) - (head[v] ?? 0)
    deg[v] = d
    if (d > top) top = d
  }
  const bins = new Int32Array(top + 2)
  for (let v = 0; v < count; v++) {
    const at = (deg[v] ?? 0) + 1
    bins[at] = (bins[at] ?? 0) + 1
  }
  for (let d = 1; d <= top + 1; d++) bins[d] = (bins[d] ?? 0) + (bins[d - 1] ?? 0)
  const order = new Int32Array(count)
  const place = new Int32Array(count)
  const cursor = bins.slice(0, top + 1)
  for (let v = 0; v < count; v++) {
    const at = cursor[deg[v] ?? 0] ?? 0
    cursor[deg[v] ?? 0] = at + 1
    order[at] = v
    place[v] = at
  }
  const core = new Int32Array(count)
  let max = 0
  for (let i = 0; i < count; i++) {
    const u = order[i] ?? 0
    const du = deg[u] ?? 0
    core[u] = du
    if (du > max) max = du
    for (let a = head[u] ?? 0; a < (head[u + 1] ?? 0); a++) {
      const w = to[a] ?? 0
      const dw = deg[w] ?? 0
      if (dw <= du) continue
      deg[w] = dw - 1
      const pw = place[w] ?? 0
      const pv = bins[dw] ?? 0
      if (pw !== pv) {
        const other = order[pv] ?? 0
        order[pw] = other
        place[other] = pw
        order[pv] = w
        place[w] = pv
      }
      bins[dw] = pv + 1
    }
  }
  return { core, max }
}
