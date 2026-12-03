import { defineGraph, edges, type GraphInstance, mountGraph, nodes, raw } from '@bruno00o/graph'
import { createZoomClusters, type FollowedZoomClusters } from '@bruno00o/graph/clusters'
import { force } from '@bruno00o/graph/layouts/force'
import { random } from '../shared/random'
import { messages } from './messages'
import '../shared/overlays.css'

interface Item {
  readonly id: string
  readonly label: string
  readonly team: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

let next = random(29)
let items: readonly Item[] = []
let links: readonly Link[] = []
let teams = 0

function grow(count: number, size: () => number): void {
  const nextItems = [...items]
  const nextLinks = [...links]
  const link = (from: Item, to: Item | undefined) => {
    if (to && from !== to) nextLinks.push({ id: `l${nextLinks.length}`, from: from.id, to: to.id })
  }
  for (let round = 0; round < count; round++) {
    const first = nextItems.length
    const members = size()
    const team = teams++
    for (let index = 0; index < members; index++) {
      const item = { id: `n${nextItems.length}`, label: messages.node(nextItems.length + 1), team }
      nextItems.push(item)
      if (index > 0) link(item, nextItems[first + Math.floor(next() * index)])
      if (index > 2 && next() < 0.25) link(item, nextItems[first + Math.floor(next() * index)])
    }
    if (first > 0) link(nextItems[first] as Item, nextItems[Math.floor(next() * first)])
  }
  items = nextItems
  links = nextLinks
}

const layout = force()

function definitionOf(clusters: FollowedZoomClusters<Item>) {
  return defineGraph({
    marks: [
      edges(clusters.edges, {
        source: 'source',
        target: 'target',
        width: raw((edge) => Math.min(7, 1 + Math.log2(edge.count))),
        opacity: 0.6,
        minZoom: (edge) => edge.minZoom,
        maxZoom: (edge) => edge.maxZoom,
      }),
      edges(links, { name: 'links', source: 'from', target: 'to', width: 1, opacity: 0.6 }),
      nodes(clusters.nodes, {
        name: 'groups',
        x: 'x',
        y: 'y',
        units: 'screen',
        color: raw(() => 'var(--graph-cat-1)'),
        size: raw((group) => Math.min(56, 12 + 4.5 * Math.log2(group.count))),
        label: { text: (group) => String(group.count), placement: 'center', size: 11 },
        minZoom: (group) => group.minZoom,
        maxZoom: (group) => group.maxZoom,
      }),
      nodes(items, {
        name: 'items',
        size: 8,
        units: 'screen',
        color: 'team',
        minZoom: clusters.minZoom,
      }),
    ],
    layout: clusters.layout(layout),
  })
}

export function mount(container: HTMLElement): GraphInstance {
  next = random(29)
  items = []
  links = []
  teams = 0
  grow(14, () => 20 + Math.floor(next() * 50))
  const clusters = createZoomClusters<Item>({ radius: 50 })
  const graph = mountGraph(container, {
    definition: definitionOf(clusters),
    ariaLabel: messages.graphLabel(items.length, links.length),
  })
  clusters.follow(graph, { nodes: 'items', edges: 'links' })

  let moved = false
  const offView = graph.on('viewchange', ({ origin }) => {
    if (origin === 'user') moved = true
  })
  clusters
    .settled()
    .then(() => {
      offView()
      const middles = clusters.levels.map((level) => level * Math.SQRT2)
      const view = graph.view.get()
      const zoom = middles.filter((middle) => middle <= view.zoom).at(-1) ?? middles[0]
      if (!moved && zoom !== undefined) graph.view.set({ ...view, zoom }, { duration: 300 })
    })
    .catch(() => {})

  const status = document.createElement('output')
  status.className = 'example-status'
  status.setAttribute('aria-live', 'polite')
  let groups = 0
  let hovered: string | null = null
  const describe = () => {
    status.textContent =
      hovered ?? (graph.store.get().layout.running ? messages.waiting : messages.groups(groups))
  }
  const subscription = clusters.nodes.subscribeChanges(
    (changes) => {
      for (const change of changes) {
        if (change.type === 'insert') groups++
        else if (change.type === 'delete') groups--
      }
      describe()
    },
    { includeInitialState: true },
  )
  const layoutWatch = graph.store.subscribe(describe)
  graph.on('pointerenter', ({ target }) => {
    if (target.kind !== 'node') return
    hovered = target.mark === 'groups' ? messages.group(target.datum.count) : target.datum.label
    describe()
  })
  graph.on('pointerleave', () => {
    hovered = null
    describe()
  })
  graph.on('click', ({ target }) => {
    if (target?.kind !== 'node' || target.mark !== 'groups') return
    graph.view.fit({ nodes: target.datum.members, padding: 60, duration: 600 })
  })

  const actions = document.createElement('div')
  actions.className = 'example-actions'
  const again = document.createElement('button')
  again.type = 'button'
  again.className = 'example-button'
  again.textContent = messages.layOut
  again.addEventListener('click', () => {
    graph.layout.run(undefined, { fit: true })
  })
  const more = document.createElement('button')
  more.type = 'button'
  more.className = 'example-button'
  more.textContent = messages.grow
  more.addEventListener('click', () => {
    grow(1, () => 60)
    graph.update({ definition: definitionOf(clusters) })
  })
  actions.append(again, more)
  container.append(actions, status)
  graph.signal.addEventListener('abort', () => {
    subscription.unsubscribe()
    layoutWatch.unsubscribe()
    actions.remove()
    status.remove()
  })
  return graph
}
