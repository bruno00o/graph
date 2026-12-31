import type { ExampleMeta } from '../types'

export default {
  title: 'Graph measures',
  description:
    'Components, communities, cores and node rank read the data once before mounting. A menu colors the nodes by component, by community, by core number or by rank.',
  hint: 'Switch the measure to recolor the graph.',
  category: 'analysis',
  order: 110,
  tags: ['Vanilla'],
  keywords: ['centrality', 'pagerank', 'community detection', 'clustering', 'analytics'],
  api: ['analysis', 'nodes', 'edges'],
  guides: ['analysis'],
} satisfies ExampleMeta
