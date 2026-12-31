import type { ExampleMeta } from '../types'

export default {
  title: 'Edges along their carriers',
  description:
    'Edges drawn along the trace of other edges, chained through their waypoints with rounded corners, and spread into parallel lanes. The chains are recomputed as the carriers move.',
  hint: 'Drag a node: the followed lines and their parallel lanes stay on the trace of their carriers.',
  category: 'edges',
  order: 125,
  tags: ['Vanilla'],
  keywords: ['metro map', 'offset', 'shared path'],
  api: ['edges'],
  guides: ['marks#follow'],
} satisfies ExampleMeta
