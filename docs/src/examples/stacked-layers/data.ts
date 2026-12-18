import { random } from '../shared/random'

export const layerNames = ['lower', 'middle', 'upper'] as const

export interface Item {
  readonly id: string
  readonly label: string
  readonly x: number
  readonly y: number
  readonly layer: (typeof layerNames)[number]
  readonly tone: string
}

export interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly vertical: boolean
}

export function createStackedSample(seed: number): { items: Item[]; links: Link[] } {
  const next = random(seed)
  const places = Array.from({ length: 7 }, (_, index) => ({
    id: `p${index}`,
    x: Math.round((next() - 0.5) * 520),
    y: Math.round((next() - 0.5) * 360),
  }))
  const items = layerNames.flatMap((layer, level) =>
    places.map((place, index) => ({
      id: `${level}-${place.id}`,
      label: `L${level + 1} P${index + 1}`,
      x: place.x,
      y: place.y,
      layer,
      tone: `var(--graph-cat-${level + 1})`,
    })),
  )
  const links: Link[] = []
  const add = (from: string, to: string, vertical = false) => {
    links.push({ id: `e${links.length}`, from, to, vertical })
  }
  for (let level = 0; level < layerNames.length; level++) {
    for (let index = 0; index + 1 < places.length; index++) {
      add(`${level}-p${index}`, `${level}-p${index + 1}`)
    }
  }
  for (let index = 0; index < places.length; index++) {
    add(`0-p${index}`, `1-p${index}`, true)
    add(`1-p${index}`, `2-p${index}`, true)
  }
  return { items, links }
}
