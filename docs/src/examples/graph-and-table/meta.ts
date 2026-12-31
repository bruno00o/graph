import type { ExampleMeta } from '../types'

export default {
  title: 'A table beside the graph',
  description:
    'Recipes and their ingredients, in a graph and in a table that say the same thing. The search filters both, the chosen row is the selected node, and what it is linked to is written as buttons.',
  hint: 'Choose a row or a node, follow its links under the table, or search for another name.',
  category: 'interaction',
  order: 105,
  tags: ['React'],
  keywords: ['accessibility', 'a11y', 'screen reader', 'list', 'sidebar', 'sort', 'data grid'],
  api: ['graph-component', 'graph-instance'],
  guides: [
    'accessibility#put-a-list-beside-the-graph',
    'react#controlled-selection',
    'interaction#controlled-selection',
    'states',
  ],
  thumbnail: { panels: true },
} satisfies ExampleMeta
