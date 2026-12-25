import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'
import { createHoverPreview } from '@bruno00o/graph/preview'
import { messages } from '../shared/messages'
import { button, createPage, status, themeToggle } from '../shared/page'

interface Item {
  readonly id: string
  readonly label: string
  readonly parent?: string
  readonly x?: number
  readonly y?: number
}

const groups = ['north', 'south', 'east', 'west']
const items: Item[] = groups.flatMap((group, index) => [
  { id: group, label: messages.previewGroup(index + 1) },
  ...Array.from({ length: 6 }, (_, member) => ({
    id: `${group}-${member}`,
    label: messages.previewItem(member + 1),
    parent: group,
    x: (index % 2) * 320 + (member % 3) * 40,
    y: Math.floor(index / 2) * 220 + Math.floor(member / 3) * 40,
  })),
])
const links = groups.slice(1).map((group, index) => ({
  id: group,
  from: `${groups[index]}-0`,
  to: `${group}-0`,
}))

const { header, main } = createPage(messages.preview)
const shadow = new URLSearchParams(location.search).get('root') === 'shadow'

function shadowPlace(): HTMLElement {
  const root = main.attachShadow({ mode: 'open' })
  const place = document.createElement('div')
  place.style.height = '100%'
  const styles = document.querySelectorAll('link[rel="stylesheet"], style')
  root.append(...[...styles].map((style) => style.cloneNode(true)), place)
  return place
}

const graph = mountGraph(shadow ? shadowPlace() : main, {
  definition: defineGraph({
    marks: [
      edges(links, { source: 'from', target: 'to' }),
      nodes(items, { x: 'x', y: 'y', parent: 'parent', label: 'label', size: 28 }),
    ],
    interaction: { fold: true },
    layout: null,
  }),
  initialFolded: groups,
  ariaLabel: messages.previewLabel,
})

const element = document.createElement('div')
element.className = 'preview'
const title = document.createElement('strong')
const opened = status()
const unfold = button(messages.previewUnfold, () => {
  const key = preview.store.state.target?.key
  if (key !== undefined) graph.groups.unfold([key])
})
const select = button(messages.previewSelect, () => {
  const key = preview.store.state.target?.key
  if (key !== undefined) graph.selection.set({ nodes: [key] })
})
element.append(title, unfold, select)
const preview = createHoverPreview(graph, { element })
preview.store.subscribe(({ target }) => {
  const item = items.find((candidate) => candidate.id === target?.key)
  if (item) title.textContent = item.label
  opened.textContent = item ? messages.previewOpen(item.label) : ''
})

header.append(themeToggle(messages.dark, messages.light), opened)
main.after(button(messages.previewFit, () => graph.view.fit()))

Object.assign(window, { graph, preview })
