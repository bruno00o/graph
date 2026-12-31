import type { ExampleMeta } from '../types'

export default {
  title: 'Groups by zoom with forces',
  description:
    '`createZoomClusters` keeps the groups of `zoomClusters` in step with a force layout and with drags. The layout never sees the groups; while nodes move, each group follows the mean of its members, and the groups are computed again once the graph rests.',
  hint: 'Lay out again or drag a node, then zoom in and out. Drop a group to move its nodes along.',
  category: 'layouts',
  order: 115,
  tags: ['Vanilla'],
  keywords: ['clustering', 'aggregate'],
  api: ['zoom-clusters', 'force'],
  guides: ['zoom#with-a-layout-or-drags', 'zoom#group-nodes-by-zoom'],
} satisfies ExampleMeta
