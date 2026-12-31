import { defineGraph, edges, type GraphInstance, mountGraph, nodes, raw } from '@bruno00o/graph'
import { layers } from '@bruno00o/graph/layouts'
import { force } from '@bruno00o/graph/layouts/force'
import { createHoverPreview, type Subgraph, subgraphOf } from '@bruno00o/graph/preview'
import { chapters, type Item, items, links, type Use } from './cookbook'
import { messages } from './messages'
import '../shared/overlays.css'
import './preview.css'

const start = 'Desserts'
const recipesOf = (chapter: string) => items.filter((item) => item.parent === chapter).length
const colorOf = (item: Item | undefined) =>
  `var(--graph-cat-${chapters.indexOf(item?.chapter ?? '') + 1})`

const book = defineGraph({
  marks: [
    edges<Use>(links, {
      source: 'recipe',
      target: 'uses',
      opacity: 0.6,
      aggregate: { width: (aggregate) => aggregate.count },
    }),
    nodes<Item>(items, {
      parent: 'parent',
      fill: colorOf,
      size: raw((item) => (item.parent ? 12 : 20 + recipesOf(item.id) * 2)),
      label: (item) => (item.parent ? item.name : messages.chapter(item.name, recipesOf(item.id))),
      container: { padding: 14 },
    }),
  ],
  scales: { width: (value) => 1 + value / 2 },
  layout: force({ edgeLength: 110 }),
  relayout: true,
  view: { autoFit: 'layouts' },
})

function chapterGraph({ nodes: around, edges: uses }: Subgraph<Item>) {
  const inside = around.filter((node) => !node.outside)
  const outside = around.filter((node) => node.outside)
  return defineGraph({
    marks: [
      edges(uses, { key: 'key', source: 'source', target: 'target', opacity: 0.6 }),
      nodes(inside, {
        key: 'key',
        size: 10,
        fill: (node) => colorOf(node.datum),
        label: { text: (node) => node.datum?.name, placement: 'left' },
      }),
      nodes(outside, {
        key: 'key',
        size: 14,
        fill: 'var(--graph-paper-raised)',
        stroke: (node) => colorOf(node.datum),
        strokeWidth: 2,
        label: {
          text: (node) => messages.outside(node.datum?.name ?? '', node.links),
          placement: 'right',
        },
      }),
    ],
    layout: layers({
      direction: 'right',
      last: outside.map((node) => node.key),
      layerSpacing: 84,
      nodeSpacing: 16,
    }),
    transitions: { layout: 0 },
    view: { autoFit: 'layouts', fitLabels: true, padding: 6 },
  })
}

export function mount(container: HTMLElement): GraphInstance {
  const graph = mountGraph(container, {
    definition: book,
    ariaLabel: messages.graphLabel(items.length - chapters.length, chapters.length),
    initialFolded: chapters,
  })

  const card = document.createElement('section')
  card.className = 'chapter-card'
  const title = document.createElement('h2')
  const count = document.createElement('p')
  const drawing = document.createElement('div')
  drawing.className = 'chapter-graph'
  const open = document.createElement('button')
  open.type = 'button'
  open.textContent = messages.open
  card.append(title, count, drawing, open)

  const inner = mountGraph(drawing, {
    definition: chapterGraph({ nodes: [], edges: [], more: 0 }),
    ariaLabel: messages.inside(start),
    suspended: true,
    keepFrame: false,
  })
  const preview = createHoverPreview(graph, { element: card, inner })

  preview.store.subscribe(({ target }) => {
    if (!target) return
    const name = String(target.key)
    title.textContent = name
    count.textContent = messages.recipes(recipesOf(name))
    inner.update({
      definition: chapterGraph(subgraphOf(graph, [target.key])),
      ariaLabel: messages.inside(name),
    })
  })

  open.addEventListener('click', () => {
    const { target } = preview.store.get()
    if (!target) return
    preview.close()
    graph.groups.unfold([target.key])
  })
  inner.on('selectionchange', ({ selection }) => {
    if (selection.nodes.length > 0) graph.selection.set({ nodes: selection.nodes })
  })

  graph.settled().then(
    () => preview.open({ kind: 'node', key: start }),
    () => {},
  )
  graph.signal.addEventListener('abort', () => inner.destroy())

  return graph
}
