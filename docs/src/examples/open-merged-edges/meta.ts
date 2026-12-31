import type { ExampleMeta } from '../types'

export default {
  title: 'Open one merged edge',
  description:
    'Parallel links between eight nodes merge into one line per pair and kind, as wide as its count and labeled with it. Double-click a line to open it: its links draw one by one on their own lanes, each with its label, and a panel lists the lines that are open.',
  hint: 'Double-click a line to open it, and double-click one of its links to close it back. The panel lists the open lines.',
  category: 'edges',
  order: 130,
  tags: ['Vanilla'],
  keywords: ['expand', 'multigraph', 'ungroup', 'aggregate'],
  api: ['graph-instance', 'define-graph'],
  guides: ['transformations#open-one-merged-edge', 'interaction#events'],
} satisfies ExampleMeta
