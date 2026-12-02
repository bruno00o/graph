import type { Working } from './graph'

export interface RankRun {
  readonly rank: Float64Array
  readonly iterations: number
  readonly converged: boolean
}

export function powerRank(
  working: Working,
  damping: number,
  tolerance: number,
  maxIterations: number,
): RankRun {
  const { count, head, to, weight } = working
  if (count === 0) return { rank: new Float64Array(0), iterations: 0, converged: true }
  const out = new Float64Array(count)
  for (let u = 0; u < count; u++) {
    let sum = 0
    for (let a = head[u] ?? 0; a < (head[u + 1] ?? 0); a++) sum += weight ? (weight[a] ?? 1) : 1
    out[u] = sum
  }
  let rank = new Float64Array(count)
  let next = new Float64Array(count)
  rank.fill(1 / count)
  let iterations = 0
  let converged = false
  for (let step = 1; step <= maxIterations; step++) {
    next.fill(0)
    let dangling = 0
    for (let u = 0; u < count; u++) {
      const value = rank[u] ?? 0
      if (value === 0) continue
      const total = out[u] ?? 0
      if (total === 0) {
        dangling += value
        continue
      }
      const share = value / total
      for (let a = head[u] ?? 0; a < (head[u + 1] ?? 0); a++) {
        const v = to[a] ?? 0
        next[v] = (next[v] ?? 0) + share * (weight ? (weight[a] ?? 1) : 1)
      }
    }
    const carry = (damping * dangling + (1 - damping)) / count
    let diff = 0.0
    for (let v = 0; v < count; v++) {
      const value = damping * (next[v] ?? 0) + carry
      diff += Math.abs(value - (rank[v] ?? 0))
      next[v] = value
    }
    const swap = rank
    rank = next
    next = swap
    iterations = step
    if (diff <= tolerance) {
      converged = true
      break
    }
  }
  return { rank, iterations, converged }
}
