import type { ExampleMeta } from '../types'

export default {
  title: 'Nodes grouped by zoom',
  description:
    '`zoomClusters` groups the nodes that are close on screen, level by level of zoom, and merges the links between groups. From afar, each disc counts its nodes; zoom in and the discs fade out while their nodes fade in, where they always were.',
  hint: 'Zoom in and out, click a disc to frame its nodes, or change the radius.',
  category: 'time-and-maps',
  order: 45,
  tags: ['Vanilla'],
  keywords: ['clustering', 'aggregation', 'semantic zoom', 'level of detail'],
  api: ['zoom-clusters', 'nodes', 'edges'],
  guides: ['zoom#group-nodes-by-zoom'],
  harness: { select: false },
} satisfies ExampleMeta
