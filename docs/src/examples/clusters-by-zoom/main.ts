import {
  defineGraph,
  edges,
  type GraphInstance,
  mountGraph,
  nodes,
  raw,
  type View,
} from '@bruno00o/graph'
import { type ZoomClusters, zoomClusters } from '@bruno00o/graph/clusters'
import { random } from '../shared/random'
import { messages } from './messages'
import '../shared/overlays.css'

interface Spot {
  readonly id: string
  readonly label: string
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const next = random(17)
const spots: Spot[] = []
const links: Link[] = []

function around(x: number, y: number, reach: number): [number, number] {
  const turn = next() * Math.PI * 2
  const distance = Math.sqrt(next()) * reach
  return [x + Math.cos(turn) * distance, y + Math.sin(turn) * distance]
}

function add(x: number, y: number): Spot {
  const spot = { id: `s${spots.length}`, label: messages.spot(spots.length + 1), x, y }
  spots.push(spot)
  return spot
}

function link(from: Spot, to: Spot): void {
  if (from !== to) links.push({ id: `l${links.length}`, from: from.id, to: to.id })
}

const heads: Spot[] = []
for (let region = 0; region < 6; region++) {
  const angle = (region / 6) * Math.PI * 2
  const [rx, ry] = around(Math.cos(angle) * 2400, Math.sin(angle) * 2400, 500)
  for (let district = 0; district < 4; district++) {
    const [dx, dy] = around(rx, ry, 700)
    const head = add(dx, dy)
    if (heads.length > 0 && district > 0) link(head, heads[heads.length - 1] as Spot)
    heads.push(head)
    const count = 20 + Math.floor(next() * 50)
    for (let index = 0; index < count; index++) {
      const [x, y] = around(dx, dy, 60 + next() * 140)
      const spot = add(x, y)
      link(spot, next() < 0.7 ? head : (spots[spots.length - 2 - Math.floor(next() * 3)] as Spot))
    }
  }
}
for (let index = 0; index < 18; index++) {
  link(
    heads[Math.floor(next() * heads.length)] as Spot,
    heads[Math.floor(next() * heads.length)] as Spot,
  )
}

const radii = [30, 60, 120] as const

function clustersOf(radius: number): ZoomClusters {
  return zoomClusters(spots, links, { source: 'from', target: 'to', radius })
}

function definitionOf(clusters: ZoomClusters) {
  return defineGraph({
    marks: [
      edges(clusters.edges, {
        name: 'merged',
        key: 'key',
        source: 'source',
        target: 'target',
        width: raw((edge) => Math.min(7, 1 + Math.log2(edge.count))),
        opacity: 0.6,
        minZoom: (edge) => edge.minZoom,
        maxZoom: (edge) => edge.maxZoom,
      }),
      edges(links, { source: 'from', target: 'to', width: 1, opacity: 0.6 }),
      nodes(clusters.nodes, {
        name: 'groups',
        key: 'key',
        x: 'x',
        y: 'y',
        units: 'screen',
        color: raw(() => 'var(--graph-cat-1)'),
        size: raw((group) => Math.min(56, 12 + 4.5 * Math.log2(group.count))),
        label: { text: (group) => String(group.count), placement: 'center', size: 11 },
        minZoom: (group) => group.minZoom,
        maxZoom: (group) => group.maxZoom,
      }),
      nodes(spots, {
        name: 'spots',
        x: 'x',
        y: 'y',
        size: 14,
        minZoom: (spot) => clusters.minZoomOf(spot.id),
      }),
    ],
    interaction: { select: false },
  })
}

function startView(container: HTMLElement, clusters: ZoomClusters): View {
  const xs = spots.map((spot) => spot.x)
  const ys = spots.map((spot) => spot.y)
  const left = Math.min(...xs)
  const right = Math.max(...xs)
  const top = Math.min(...ys)
  const bottom = Math.max(...ys)
  const fit = Math.min(
    (container.clientWidth || 960) / (right - left),
    (container.clientHeight || 600) / (bottom - top),
  )
  const middles = clusters.levels.map((level) => level * Math.SQRT2)
  const zoom = middles.filter((middle) => middle <= fit).at(-1) ?? middles[0] ?? fit
  return { x: (left + right) / 2, y: (top + bottom) / 2, zoom }
}

export function mount(container: HTMLElement): GraphInstance {
  let radius: number = radii[1]
  const clusters = clustersOf(radius)
  const graph = mountGraph(container, {
    definition: definitionOf(clusters),
    initialView: startView(container, clusters),
    ariaLabel: messages.graphLabel(spots.length, links.length),
  })

  const status = document.createElement('output')
  status.className = 'example-status'
  status.setAttribute('aria-live', 'polite')
  graph.on('pointerenter', ({ target }) => {
    if (target.kind !== 'node') return
    status.textContent =
      target.mark === 'groups' ? messages.group(target.datum.count) : target.datum.label
  })
  graph.on('pointerleave', () => {
    status.textContent = ''
  })
  graph.on('click', ({ target }) => {
    if (target?.kind !== 'node' || target.mark !== 'groups') return
    graph.view.fit({ nodes: target.datum.members, padding: 60, duration: 600 })
  })

  const actions = document.createElement('div')
  actions.className = 'example-actions'
  const buttons = radii.map((value) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'example-button'
    button.textContent = messages.radius(value)
    button.setAttribute('aria-pressed', String(value === radius))
    button.addEventListener('click', () => {
      radius = value
      for (const [index, other] of buttons.entries()) {
        other.setAttribute('aria-pressed', String(radii[index] === radius))
      }
      graph.update({ definition: definitionOf(clustersOf(radius)) })
    })
    return button
  })
  actions.append(...buttons)
  container.append(actions, status)
  graph.signal.addEventListener('abort', () => {
    actions.remove()
    status.remove()
  })
  return graph
}
