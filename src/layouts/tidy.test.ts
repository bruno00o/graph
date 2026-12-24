import { describe, expect, it } from 'vitest'
import { type Branches, Tidy } from './tidy'

function branchesOf(parents: readonly number[]): Branches & { readonly order: Int32Array } {
  const count = new Int32Array(parents.length)
  for (const parent of parents) if (parent >= 0) count[parent] = (count[parent] ?? 0) + 1
  const lists = parents.map((): number[] => [])
  parents.forEach((parent, node) => {
    if (parent >= 0) lists[parent]?.push(node)
  })
  const order: number[] = [0]
  const first = new Int32Array(parents.length)
  for (let at = 0; at < order.length; at++) {
    const node = order[at] ?? 0
    first[node] = order.length
    for (const child of lists[node] ?? []) order.push(child)
  }
  const children = Int32Array.from(order)
  return { parent: Int32Array.from(parents), children, first, count, order: children }
}

function comparisons(parents: readonly number[]): number {
  const branches = branchesOf(parents)
  let calls = 0
  const tidy = new Tidy(branches, () => {
    calls++
    return 10
  })
  for (let at = parents.length - 1; at >= 0; at--) {
    const node = branches.order[at] ?? 0
    const from = branches.first[node] ?? 0
    tidy.middle[node] = tidy.settle(from, from + (branches.count[node] ?? 0))
  }
  return calls
}

describe('Tidy', () => {
  it('compares each node a fixed number of times, however deep or wide the tree', () => {
    const count = 20_000
    const shapes: Record<string, (node: number) => number> = {
      chain: (node) => node - 1,
      star: () => 0,
      comb: (node) => (node % 2 === 1 ? node - 1 : node - 2),
      twoChains: (node) => Math.max(0, node - 2),
      binary: (node) => (node - 1) >> 1,
      stairs: (node) => (node % 100 === 0 ? 0 : node - 1),
    }
    for (const [name, parentOf] of Object.entries(shapes)) {
      const parents = Array.from({ length: count }, (_, node) => (node === 0 ? -1 : parentOf(node)))
      expect(comparisons(parents), name).toBeLessThan(2 * count)
    }
  })
})
