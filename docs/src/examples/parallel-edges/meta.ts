import type { ExampleMeta } from '../types'

export default {
  title: 'Parallel edges and loops',
  description:
    'Several edges between the same two nodes bend apart, loops nest around their node, with arrows, dashes, flows and labels per edge.',
  hint: 'Drag a node: the curves and their labels follow. Hover an edge to read its direction.',
  category: 'edges',
  order: 10,
  tags: ['Vanilla'],
  keywords: ['multigraph', 'self loop', 'multiple edges', 'curved'],
  api: ['edges'],
  guides: ['marks', 'labels'],
} satisfies ExampleMeta
