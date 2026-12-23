import type { Key } from '@bruno00o/graph'
import { random } from '../shared/random'

export interface Item {
  readonly id: string
  readonly parent?: string
  readonly label: string | null
}

export interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const sizes = { A: 6, B: 7, C: 6, D: 6, E: 7, F: 5 }

export function createSteps(seed: number) {
  const next = random(seed)
  const groups = Object.keys(sizes)
  const items: Item[] = groups.map((id) => ({
    id,
    label: `Group ${id}`,
    ...(id === 'F' ? { parent: 'C' } : {}),
  }))
  const links: Link[] = []
  const all: string[] = []
  const pick = (from: readonly string[]) => from[Math.floor(next() * from.length)]
  const link = (from: string | undefined, to: string) => {
    if (from) links.push({ id: `${from}-${to}`, from, to })
  }
  for (const [parent, size] of Object.entries(sizes)) {
    const members: string[] = []
    for (let index = 0; index < size; index++) {
      const id = `${parent}${index + 1}`
      const source = pick(members.length > 0 ? members.slice(0, 3) : all)
      const second = members.length > 2 && next() < 0.2 ? pick(all) : undefined
      items.push({ id, parent, label: null })
      link(source, id)
      if (second !== source) link(second, id)
      members.push(id)
      all.push(id)
    }
  }
  return { items, links, groups }
}

export function shownKeys(items: readonly Item[], folded: readonly Key[]): Key[] {
  const parents = new Map(items.map((item) => [item.id, item.parent]))
  const groups = new Set(parents.values())
  const hidden = (id: string): boolean => {
    const parent = parents.get(id)
    return parent !== undefined && (folded.includes(parent) || hidden(parent))
  }
  return items
    .map((item) => item.id)
    .filter((id) => !hidden(id) && (!groups.has(id) || folded.includes(id)))
}
