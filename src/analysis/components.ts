import type { Working } from './graph'

export interface Found {
  readonly compOf: Int32Array
  readonly count: number
}

export function weakComponents(working: Working): Found {
  const { count, head, to } = working
  const parent = new Int32Array(count)
  const size = new Int32Array(count).fill(1)
  for (let i = 0; i < count; i++) parent[i] = i
  const find = (node: number): number => {
    let at = node
    for (;;) {
      const above = parent[at] ?? at
      if (above === at) break
      const grand = parent[above] ?? above
      parent[at] = grand
      at = grand
    }
    return at
  }
  for (let u = 0; u < count; u++) {
    for (let a = head[u] ?? 0; a < (head[u + 1] ?? 0); a++) {
      const v = to[a] ?? 0
      const ru = find(u)
      const rv = find(v)
      if (ru === rv) continue
      if ((size[ru] ?? 0) < (size[rv] ?? 0)) parent[ru] = rv
      else {
        parent[rv] = ru
        size[ru] = (size[ru] ?? 0) + (size[rv] ?? 0)
      }
    }
  }
  const compOf = new Int32Array(count).fill(-1)
  let comps = 0
  for (let p = 0; p < count; p++) {
    const root = find(p)
    if ((compOf[root] ?? -1) < 0) compOf[root] = comps++
    compOf[p] = compOf[root] ?? -1
  }
  return { compOf, count: comps }
}

export function strongComponents(working: Working): Found {
  const { count, head, to } = working
  const index = new Int32Array(count).fill(-1)
  const low = new Int32Array(count)
  const onStack = new Uint8Array(count)
  const stack = new Int32Array(count)
  const frames = new Int32Array(count)
  const iter = new Int32Array(count)
  const compOf = new Int32Array(count).fill(-1)
  let time = 0
  let sp = 0
  let comps = 0
  for (let root = 0; root < count; root++) {
    if ((index[root] ?? -1) >= 0) continue
    index[root] = time
    low[root] = time
    time++
    stack[sp++] = root
    onStack[root] = 1
    frames[0] = root
    iter[0] = head[root] ?? 0
    let depth = 1
    while (depth > 0) {
      const frame = depth - 1
      const v = frames[frame] ?? 0
      let advanced = false
      for (let a = iter[frame] ?? 0; a < (head[v + 1] ?? 0); a++) {
        const w = to[a] ?? 0
        if ((index[w] ?? -1) < 0) {
          iter[frame] = a + 1
          index[w] = time
          low[w] = time
          time++
          stack[sp++] = w
          onStack[w] = 1
          frames[depth] = w
          iter[depth] = head[w] ?? 0
          depth++
          advanced = true
          break
        }
        if (onStack[w] === 1 && (index[w] ?? 0) < (low[v] ?? 0)) low[v] = index[w] ?? 0
      }
      if (advanced) continue
      depth--
      if ((low[v] ?? 0) === (index[v] ?? 0)) {
        for (;;) {
          const w = stack[--sp] ?? 0
          onStack[w] = 0
          compOf[w] = comps
          if (w === v) break
        }
        comps++
      }
      if (depth > 0) {
        const parent = frames[depth - 1] ?? 0
        if ((low[v] ?? 0) < (low[parent] ?? 0)) low[parent] = low[v] ?? 0
      }
    }
  }
  return { compOf, count: comps }
}
