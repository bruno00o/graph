import { afterEach, describe, expect, it, vi } from 'vitest'
import { raw } from '../core/raw'
import { defineGraph } from '../define-graph'
import { exportDrawio, exportSvg } from '../export'
import { edges, nodes } from '../marks'
import { createGraph } from './index'

type Item = { id: string; x: number; y: number }
type Link = { id: string; from: string; to: string }

const items: Item[] = [
  { id: 'a', x: 0, y: 0 },
  { id: 'b', x: 300, y: 0 },
  { id: 'c', x: 150, y: 200 },
  { id: 'd', x: 250, y: 200 },
]
const links: Link[] = [
  { id: 'ab', from: 'a', to: 'b' },
  { id: 'cd', from: 'c', to: 'd' },
]

afterEach(() => {
  vi.restoreAllMocks()
})

describe('looks without a page', () => {
  it('exports what a graph whose channels give the same values exports', async () => {
    const looked = createGraph({
      definition: defineGraph({
        marks: [
          nodes(items, { x: 'x', y: 'y', label: 'id' }),
          edges(links, { source: 'from', target: 'to', label: 'id' }),
        ],
        looks: ['live'],
      }),
    })
    looked.looks.set('live', {
      nodes: {
        keys: ['a'],
        look: { fill: 'red', stroke: 'gold', strokeWidth: 2, label: { text: 'A', color: 'navy' } },
      },
      edges: { keys: ['cd'], look: { stroke: 'teal', width: 4, dash: 'dashed', label: 'CD' } },
    })
    const marked = (id: string) => id === 'a'
    const onA =
      <V>(value: V) =>
      (item: Item): V =>
        marked(item.id) ? value : (null as V)
    const onCd =
      <V>(value: V) =>
      (link: Link): V =>
        link.id === 'cd' ? value : (null as V)
    const channels = createGraph({
      definition: defineGraph({
        marks: [
          nodes(items, {
            x: 'x',
            y: 'y',
            label: {
              text: (item) => (marked(item.id) ? 'A' : item.id),
              color: onA('navy'),
            },
            fill: onA('red'),
            stroke: onA('gold'),
            strokeWidth: onA(2),
          }),
          edges(links, {
            source: 'from',
            target: 'to',
            label: (link) => (link.id === 'cd' ? 'CD' : link.id),
            stroke: onCd('teal'),
            width: raw((link) => (link.id === 'cd' ? 4 : 1.5)),
            dash: (link) => (link.id === 'cd' ? 'dashed' : 'solid'),
          }),
        ],
      }),
    })
    await looked.settled()
    await channels.settled()
    const svg = await exportSvg(looked)
    expect(svg).toContain('#ff0000')
    expect(svg).toBe(await exportSvg(channels))
    expect(await exportDrawio(looked)).toBe(await exportDrawio(channels))
    looked.destroy()
    channels.destroy()
  })
})
