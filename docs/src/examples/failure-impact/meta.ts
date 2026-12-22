import type { ExampleMeta } from '../types'

export default {
  title: 'Failure impact',
  description:
    'One company infrastructure seen through three layers of edges: service connections ride on network links, which ride on cables. Click an edge to light what carries it and what it carries, and cut a cable to see which services fall.',
  hint: 'Click an edge to light its carriers and its cargo. Switch to Cut, then click a cable to drop everything it carries. Double-click a merged line to open the links it merges.',
  category: 'analysis',
  order: 120,
  tags: ['Vanilla'],
  api: ['define-graph', 'edges', 'support', 'events'],
  guides: [
    'multilayer',
    'marks',
    'states#part-of-a-merged-edge-in-a-state',
    'states#dash-edges-and-shapes',
    'transformations#open-one-merged-edge',
  ],
} satisfies ExampleMeta
