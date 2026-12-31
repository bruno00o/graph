import type { ExampleMeta } from '../types'

export default {
  title: 'Shapes under the graph',
  description:
    'Free shapes drawn under the nodes and edges: an area with a hole, a ring, a rounded rectangle and a dashed line, with nodes placed over them by their coordinates. Shapes and nodes share a color scale and a legend, shapes are selected like nodes, and a selected zone fades the rest of the graph.',
  hint: 'Click a shape to select it and fade the rest, Shift and drag to lasso, and zoom into the rectangle to see its plots. Press Frame to fit each shape in turn, and a zone of the legend to hide it.',
  category: 'structure',
  order: 100,
  tags: ['Vanilla'],
  keywords: ['background areas', 'regions', 'floor plan', 'annotations'],
  api: ['shapes', 'graph-instance', 'events', 'legend'],
  guides: [
    'shapes#color-by-data',
    'shapes#selecting-and-hovering',
    'shapes#states',
    'shapes#zoom-time-and-layers',
  ],
} satisfies ExampleMeta
