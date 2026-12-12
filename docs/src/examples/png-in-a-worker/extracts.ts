import { defineGraph, edges, type Layout, nodes } from '@bruno00o/graph'
import { createSample, type Item, type Link } from '../shared/data'

export const sample = createSample(480, 760, 6, 11, 0.04)

export const groups: readonly string[] = [...new Set(sample.items.map((item) => item.group))].sort()

export function overview() {
  return defineGraph({
    marks: [
      edges<Link>(sample.links, { source: 'from', target: 'to', opacity: 0.45 }),
      nodes<Item>(sample.items, {
        x: 'x',
        y: 'y',
        color: 'group',
        size: 'weight',
        units: 'screen',
      }),
    ],
    scales: { size: { range: [4, 11] }, color: { domain: groups } },
    view: { padding: { top: 32, right: 290, bottom: 32, left: 32 } },
    layout: null,
  })
}

export function extract(group: string, layout: Layout) {
  const items = sample.items.filter((item) => item.group === group)
  const kept = new Set(items.map((item) => item.id))
  const links = sample.links.filter((link) => kept.has(link.from) && kept.has(link.to))
  return defineGraph({
    marks: [
      edges<Link>(links, { source: 'from', target: 'to', arrow: 'target' }),
      nodes<Item>(items, { color: 'group', size: 'weight', label: 'label' }),
    ],
    scales: { size: { range: [10, 28] }, color: { domain: groups } },
    layout,
  })
}
