import {
  createPathFinder,
  defineGraph,
  edges,
  type GraphInstance,
  type Key,
  mountGraph,
  nodes,
} from '@bruno00o/graph'
import { communities, components, cores, nodeRank } from '@bruno00o/graph/analysis'
import { force } from '@bruno00o/graph/layouts/force'
import { createSample, type Item, type Link } from '../shared/data'
import { messages } from './messages'
import '../shared/overlays.css'
import '../shared/controls.css'

const { items, links } = createSample(300, 400, 12, 21, 0.02)

const finder = createPathFinder({
  marks: [nodes<Item>(items), edges<Link>(links, { source: 'from', target: 'to' })],
})
const found = components(finder)
const dense = communities(finder)
const k = cores(finder)
const rank = nodeRank(finder)

const palette = (place: number) =>
  place < 8 ? `var(--graph-cat-${place + 1})` : 'var(--graph-node)'

function byGroup(groups: readonly (readonly Key[])[]): Map<Key, string> {
  return new Map(groups.flatMap((group, place) => group.map((key) => [key, palette(place)])))
}

const byCore = new Map<Key, string>()
for (const item of items) byCore.set(item.id, palette(k.of(item.id)))

const byRank = new Map<Key, string>()
const ordered = rank.top(items.length)
ordered.forEach((key, place) => {
  byRank.set(key, palette(Math.floor((place * 8) / ordered.length)))
})

finder.destroy()

const fills = {
  component: byGroup(found.groups),
  community: byGroup(dense.groups),
  core: byCore,
  rank: byRank,
}
type Mode = keyof typeof fills
const modes = Object.keys(fills) as Mode[]

function definition(mode: Mode) {
  return defineGraph({
    marks: [
      edges<Link>(links, { source: 'from', target: 'to' }),
      nodes<Item>(items, {
        fill: (item) => fills[mode].get(item.id) ?? 'var(--graph-node)',
        size: 'weight',
        label: 'label',
      }),
    ],
    scales: { size: { range: [8, 28] } },
    layout: force(),
  })
}

export function mount(container: HTMLElement): GraphInstance {
  let mode: Mode = 'component'
  const graph = mountGraph(container, {
    definition: definition(mode),
    ariaLabel: messages.graphLabel,
  })

  const status = document.createElement('output')
  status.className = 'example-status'
  status.textContent = messages.summary(found.count, dense.count, k.max, String(ordered[0]))

  const actions = document.createElement('div')
  actions.className = 'example-actions'
  const buttons = modes.map((each) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'example-button'
    button.textContent = messages.modes[each]
    button.setAttribute('aria-pressed', String(each === mode))
    button.addEventListener('click', () => {
      if (each === mode) return
      mode = each
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === button))
      graph.update({ definition: definition(mode) })
    })
    actions.append(button)
    return button
  })
  container.append(actions, status)

  return graph
}
