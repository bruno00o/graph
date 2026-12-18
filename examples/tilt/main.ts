import { defineGraph, edges, mountGraph, nodes } from '@bruno00o/graph'
import { stackedLayers } from '@bruno00o/graph/tilt'
import { button, createPage } from '../shared/page'

interface Item {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly label: string
  readonly tone: string
  readonly count: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly label: string
  readonly bend: number
}

const items: Item[] = [
  { id: 'a0', x: -220, y: -100, label: 'A0', tone: 'var(--graph-cat-1)', count: 1 },
  { id: 'a1', x: 0, y: -130, label: 'A1', tone: 'var(--graph-cat-1)', count: 2 },
  { id: 'a2', x: 220, y: -90, label: 'A2', tone: 'var(--graph-cat-1)', count: 3 },
  { id: 'b0', x: -220, y: -100, label: 'B0', tone: 'var(--graph-cat-2)', count: 4 },
  { id: 'b1', x: 0, y: -130, label: 'B1', tone: 'var(--graph-cat-2)', count: 5 },
  { id: 'b2', x: 220, y: -90, label: 'B2', tone: 'var(--graph-cat-2)', count: 6 },
  { id: 'c0', x: -220, y: -100, label: 'C0', tone: 'var(--graph-cat-3)', count: 7 },
  { id: 'c1', x: 0, y: -130, label: 'C1', tone: 'var(--graph-cat-3)', count: 8 },
  { id: 'c2', x: 220, y: -90, label: 'C2', tone: 'var(--graph-cat-3)', count: 9 },
]

const links: Link[] = [
  { id: 'l0', from: 'a0', to: 'a1', label: 'L0', bend: 0 },
  { id: 'l1', from: 'a1', to: 'a2', label: 'L1', bend: 0.12 },
  { id: 'l2', from: 'b0', to: 'b1', label: 'L2', bend: 0 },
  { id: 'l3', from: 'b1', to: 'b2', label: 'L3', bend: -0.12 },
  { id: 'l4', from: 'c0', to: 'c1', label: 'L4', bend: 0 },
  { id: 'l5', from: 'c1', to: 'c2', label: 'L5', bend: 0.12 },
  { id: 'l6', from: 'a0', to: 'b0', label: 'L6', bend: 0 },
  { id: 'l7', from: 'b1', to: 'c1', label: 'L7', bend: 0 },
  { id: 'l8', from: 'a2', to: 'c2', label: 'L8', bend: 0.08 },
  { id: 'l9', from: 'b2', to: 'b2', label: 'L9', bend: 0.3 },
  { id: 'l10', from: 'a0', to: 'a1', label: 'L10', bend: -0.12 },
]

const layers = [
  ['lower', 'a', 'Lower'],
  ['middle', 'b', 'Middle'],
  ['upper', 'c', 'Upper'],
] as const

const params = new URLSearchParams(location.search)
const maxPitch = (62 * Math.PI) / 180
const definition = defineGraph({
  marks: [
    edges<Link>(links, {
      source: 'from',
      target: 'to',
      arrow: 'target',
      label: { text: 'label' },
    }),
    ...layers.map(([layer, prefix]) =>
      nodes<Item>(
        items.filter((item) => item.id.startsWith(prefix)),
        {
          x: 'x',
          y: 'y',
          layer,
          color: 'tone',
          size: 30,
          label: 'label',
          badges: { topRight: (item) => ({ text: String(item.count) }) },
        },
      ),
    ),
  ],
  tilt: params.has('notilt')
    ? null
    : stackedLayers({
        gap: 110,
        planes: {
          fill: Object.fromEntries(
            layers.map(([layer], at) => [
              layer,
              `color-mix(in srgb, var(--graph-cat-${at + 1}) 10%, transparent)`,
            ]),
          ),
          stroke: Object.fromEntries(
            layers.map(([layer], at) => [layer, `var(--graph-cat-${at + 1})`]),
          ),
          label: Object.fromEntries(layers.map(([layer, , name]) => [layer, name])),
        },
      }),
})

const { header, main } = createPage('Stacked layers')
const hint = document.createElement('span')
hint.className = 'hint'
hint.textContent =
  'Shift+drag from empty space to tilt and rotate. PageUp/PageDown tilt, Shift+PageUp/PageDown rotates, Home flattens.'
header.append(hint)
const flat = params.has('flat') || params.has('notilt')
const graph = mountGraph(main, {
  definition,
  ariaLabel: 'Calques empilés',
  initialView: { x: 0, y: 20, zoom: 1.15, ...(flat ? {} : { yaw: 0.55, pitch: maxPitch }) },
})
graph.view.fit({ duration: 0 })

const controls = document.createElement('span')
header.append(controls)
controls.append(
  button('Stacked', () => {
    const view = graph.view.get()
    graph.view.set({ ...view, yaw: 0.55, pitch: maxPitch }, { duration: 400 })
  }),
  button('Flat', () => {
    const view = graph.view.get()
    graph.view.set({ x: view.x, y: view.y, zoom: view.zoom }, { duration: 400 })
  }),
)
for (const [layer, , name] of layers) {
  controls.append(button(name, () => graph.layers.toggle(layer)))
}

Object.assign(window, { graph })
