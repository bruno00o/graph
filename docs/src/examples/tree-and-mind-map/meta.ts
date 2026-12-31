import type { ExampleMeta } from '../types'

export default {
  title: 'Tree and mind map',
  description:
    'A tree of boxes, each parent centered on its children and the children in the order of the data. As a mind map, the branches of the root share its two sides.',
  hint: 'Switch between the mind map and the tree, then turn it. Zoom in to read the wide ones.',
  category: 'layouts',
  order: 55,
  tags: ['Vanilla'],
  keywords: ['org chart', 'organization chart', 'hierarchy', 'family tree', 'top down'],
  api: ['layouts', 'routing'],
  guides: ['layout#trees-and-mind-maps', 'routing'],
} satisfies ExampleMeta
