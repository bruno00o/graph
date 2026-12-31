import type { ExampleMeta } from '../types'

export default {
  title: 'Indented tree',
  description:
    'A tree drawn like the folders of a file browser: one node per row, each branch under its parent and further to the right, with elbow lines that share one trunk.',
  hint: 'Switch between boxes and dots. Drag a node, and its lines follow.',
  category: 'layouts',
  order: 56,
  tags: ['Vanilla'],
  keywords: ['directory', 'outline', 'hierarchy', 'tree view'],
  api: ['layouts', 'routing'],
  guides: ['layout#indented-trees', 'routing#elbows'],
} satisfies ExampleMeta
