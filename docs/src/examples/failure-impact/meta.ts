import type { ExampleMeta } from '../types'

export default {
  title: 'Failure impact',
  description:
    'What breaks when one ingredient runs out? A dependency graph in three layers of edges: recipes are made with preparations, which are made with ingredients. Click an edge to light what it depends on and what depends on it, and remove an ingredient to see which recipes are lost.',
  hint: 'Click an edge to light what it is made with and what is made with it. Switch to Remove, then click a thick ingredient line to lose everything made with it. Double-click a merged line to open its preparations.',
  category: 'analysis',
  order: 120,
  tags: ['Vanilla'],
  keywords: ['what if', 'impact analysis', 'blast radius'],
  api: ['define-graph', 'edges', 'support', 'events'],
  guides: [
    'multilayer',
    'marks',
    'states#part-of-a-merged-edge-in-a-state',
    'states#dash-edges-and-shapes',
    'transformations#open-one-merged-edge',
  ],
} satisfies ExampleMeta
