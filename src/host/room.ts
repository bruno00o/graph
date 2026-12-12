import { groupGap, separateGroups } from '../core/group-separation'
import { type GroupTree, groupTree } from '../core/group-tree'
import type { LayoutGraph } from '../types'

function seedsOf(tree: GroupTree, grown: ReadonlySet<number>): Uint8Array {
  const seeds = new Uint8Array(tree.count)
  for (const group of grown) {
    for (let slot = tree.slotOf[group] ?? -1; slot >= 0 && seeds[slot] !== 1; ) {
      seeds[slot] = 1
      slot = tree.parent[slot] ?? -1
    }
  }
  return seeds
}

export function clearRoom(
  graph: LayoutGraph,
  grown: ReadonlySet<number> | null = null,
): Float32Array | null {
  const tree = groupTree(graph.capacity, graph.alive, graph.groups)
  if (!tree) return null
  const fixed = new Uint8Array(graph.capacity)
  for (let index = 0; index < graph.capacity; index++) {
    fixed[index] = graph.movable[index] === 1 ? 0 : 1
  }
  const xy = Float32Array.from(graph.xy)
  separateGroups(tree, graph.alive, graph.radius, fixed, xy, {
    spacing: 0,
    groupSpacing: groupGap,
    rounds: 64,
    nodes: 'moved',
    seeds: grown ? seedsOf(tree, grown) : undefined,
  })
  return xy
}

interface Lent {
  readonly homeX: number
  readonly homeY: number
  x: number
  y: number
  readonly groups: Set<number>
}

export class RoomLedger {
  readonly #lent = new Map<number, Lent>()

  get empty(): boolean {
    return this.#lent.size === 0
  }

  lend(
    index: number,
    homeX: number,
    homeY: number,
    x: number,
    y: number,
    groups: ReadonlySet<number>,
  ): void {
    const was = this.#lent.get(index)
    if (was && same(was.x, homeX) && same(was.y, homeY)) {
      was.x = x
      was.y = y
      for (const group of groups) was.groups.add(group)
      return
    }
    this.#lent.set(index, { homeX, homeY, x, y, groups: new Set(groups) })
  }

  forget(removed: readonly { readonly index: number }[]): void {
    if (this.#lent.size === 0 || removed.length === 0) return
    const gone = new Set<number>()
    for (const { index } of removed) {
      gone.add(index)
      this.#lent.delete(index)
    }
    for (const [index, lent] of this.#lent) {
      for (const group of gone) lent.groups.delete(group)
      if (lent.groups.size === 0) this.#lent.delete(index)
    }
  }

  takeBack(
    closed: (group: number) => boolean,
    visit: (index: number, homeX: number, homeY: number, x: number, y: number) => void,
  ): void {
    for (const [index, lent] of this.#lent) {
      for (const group of lent.groups) if (closed(group)) lent.groups.delete(group)
      if (lent.groups.size > 0) continue
      this.#lent.delete(index)
      visit(index, lent.homeX, lent.homeY, lent.x, lent.y)
    }
  }
}

export function same(a: number, b: number): boolean {
  return Math.fround(a) === Math.fround(b)
}
