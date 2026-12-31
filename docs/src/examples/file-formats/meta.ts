import type { ExampleMeta } from '../types'

export default {
  title: 'File formats',
  description:
    'Read a graph from a GraphML, GEXF, JSON Graph Format, DOT or CSV file and save it as GraphML, GEXF, JSON Graph Format or CSV. Each sample is a small file: the GEXF one carries colors, sizes and positions, the GraphML one nested graphs, which become groups, and the DOT one subgraphs whose defaults color their nodes.',
  hint: 'Drop a file on the graph or open one, try the samples, then save the graph in another format.',
  category: 'data',
  order: 130,
  tags: ['Vanilla'],
  keywords: ['import', 'open a file', 'graphviz', 'xml'],
  api: ['formats'],
  guides: ['file-formats'],
} satisfies ExampleMeta
