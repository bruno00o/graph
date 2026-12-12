import { defineGraph, edges, type GraphDefinition, nodes } from '@bruno00o/graph'
import type { PngExportOptions } from '@bruno00o/graph/export'
import type { TextWidth } from '../../src/core/label-width'
import { createTextWidths } from '../../src/dom/text-width'

export const font = 'Arial, "Liberation Sans", Helvetica, sans-serif'

export const pngOptions: PngExportOptions = {
  region: 'graph',
  size: { width: 1200 },
  pixelRatio: 1,
}

interface Item {
  readonly id: string
  readonly label: string
  readonly group: string
  readonly weight: number
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

export function sceneDefinition(count = 200): GraphDefinition {
  let state = 7
  const random = (): number => {
    state = (state * 1103515245 + 12345) >>> 0
    return state / 2 ** 32
  }
  const items: Item[] = Array.from({ length: count }, (_, at) => {
    const angle = at * 2.399963
    const radius = 18 * Math.sqrt(at)
    return {
      id: `n${at}`,
      label: `Item ${at}`,
      group: ['north', 'south', 'east', 'west'][at % 4] ?? 'north',
      weight: 1 + Math.floor(random() * 9),
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
    }
  })
  const links: Link[] = []
  for (let at = 1; at < count; at++) {
    links.push({ id: `t${at}`, from: `n${Math.floor(random() * at)}`, to: `n${at}` })
  }
  return defineGraph({
    marks: [
      nodes(items, {
        x: 'x',
        y: 'y',
        label: (item) => item.label,
        color: (item) => item.group,
        size: (item) => item.weight,
      }),
      edges(links, { source: (link) => link.from, target: (link) => link.to, arrow: 'target' }),
    ],
    layout: null,
  })
}

export function measureText(): TextWidth {
  return createTextWidths(font).width
}
