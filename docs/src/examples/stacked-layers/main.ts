import { defineGraph, edges, type GraphInstance, mountGraph, nodes } from '@bruno00o/graph'
import { stackedLayers } from '@bruno00o/graph/tilt'
import { createStackedSample, type Item, type Link, layerNames } from './data'
import { messages } from './messages'

const { items, links } = createStackedSample(23)
const maxPitch = (62 * Math.PI) / 180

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
  tilt: stackedLayers({ gap: 90, planes: true }),
})

export function mount(container: HTMLElement): GraphInstance {
  const graph = mountGraph(container, {
    definition,
    ariaLabel: messages.graphLabel(items.length, links.length),
    initialView: { x: 0, y: 0, zoom: 1, yaw: 0.55, pitch: maxPitch },
  })
  graph.view.fit({ duration: 0 })
  return graph
}
