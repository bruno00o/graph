import { defineGraph, edges, type GraphInstance, mountGraph, nodes } from '@bruno00o/graph'
import { stackedLayers } from '@bruno00o/graph/tilt'
import { createStackedSample, type Item, type Link, layerNames } from './data'
import { messages } from './messages'
import '../shared/overlays.css'

const { items, links } = createStackedSample(23)
const maxPitch = (62 * Math.PI) / 180
const duration = 400

const definition = defineGraph({
  marks: [
    edges<Link>(links, {
      source: 'from',
      target: 'to',
      dash: (link) => (link.vertical ? 'dotted' : 'solid'),
      arrow: (link) => (link.vertical ? 'target' : 'none'),
    }),
    ...layerNames.map((layer) =>
      nodes<Item>(
        items.filter((item) => item.layer === layer),
        {
          x: 'x',
          y: 'y',
          layer,
          color: 'tone',
          size: 24,
          label: 'label',
        },
      ),
    ),
  ],
  tilt: stackedLayers({
    gap: 90,
    planes: {
      fill: Object.fromEntries(
        layerNames.map((layer, at) => [
          layer,
          `color-mix(in srgb, var(--graph-cat-${at + 1}) 10%, transparent)`,
        ]),
      ),
      stroke: Object.fromEntries(
        layerNames.map((layer, at) => [layer, `var(--graph-cat-${at + 1})`]),
      ),
      label: Object.fromEntries(
        layerNames.map((layer) => [layer, messages.layerNames[layer] ?? layer]),
      ),
    },
  }),
})

function button(text: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement('button')
  element.type = 'button'
  element.className = 'example-button'
  element.textContent = text
  element.addEventListener('click', onClick)
  return element
}

export function mount(container: HTMLElement): GraphInstance {
  const graph = mountGraph(container, {
    definition,
    ariaLabel: messages.graphLabel(items.length, links.length),
    initialView: { x: 0, y: 0, zoom: 1, yaw: 0.55, pitch: maxPitch },
  })
  graph.view.fit({ duration: 0 })
  const actions = document.createElement('div')
  actions.className = 'example-actions'
  actions.append(
    button(messages.stacked, () => {
      const view = graph.view.get()
      graph.view.set({ ...view, yaw: 0.55, pitch: maxPitch }, { duration })
    }),
    button(messages.flat, () => {
      const view = graph.view.get()
      graph.view.set({ x: view.x, y: view.y, zoom: view.zoom }, { duration })
    }),
    ...layerNames.map((layer) =>
      button(messages.layerNames[layer] ?? layer, () => graph.layers.toggle(layer)),
    ),
  )
  container.append(actions)
  return graph
}
