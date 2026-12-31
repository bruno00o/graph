import type { ExampleMeta } from '../types'

export default {
  title: 'Layer edge constraints',
  description:
    'Edges that must span two or three layers, heavy edges that stay straighter, dashed edges left out of the layer assignment, and exit nodes pinned to the last layer.',
  hint: 'Toggle the edge constraints to compare the same graph with and without them.',
  category: 'layouts',
  order: 68,
  tags: ['Vanilla'],
  keywords: ['hierarchical', 'sugiyama', 'minimum length'],
  api: ['layouts'],
  guides: ['layout#layer-edges'],
} satisfies ExampleMeta
