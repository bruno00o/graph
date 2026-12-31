import type { ExampleMeta } from '../types'

export default {
  title: 'Places grouped by zoom on a map',
  description:
    '`zoomClusters` groups nearly six thousand places by level of zoom: from afar, each disc counts the places it stands for and one line counts the links between two discs. Zoom in: the discs fade out and their places fade in, where they always were.',
  hint: 'Zoom in and out, or click a disc to frame its places.',
  category: 'time-and-maps',
  order: 190,
  tags: ['React'],
  keywords: ['clustering', 'marker cluster', 'geographic', 'aggregation'],
  api: ['zoom-clusters', 'map', 'nodes', 'edges'],
  guides: ['zoom#group-nodes-by-zoom', 'map'],
  harness: { select: false },
} satisfies ExampleMeta
