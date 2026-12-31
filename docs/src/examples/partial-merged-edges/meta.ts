import type { ExampleMeta } from '../types'

export default {
  title: 'Partly in a state',
  description:
    'Merged edges styled by the share of their members in a state: one line for a whole pair, a thin faded line for part of it.',
  hint: 'Click a line to move its pair from partly to wholly in the state, and back.',
  category: 'edges',
  order: 130,
  tags: ['Vanilla'],
  keywords: ['proportion', 'percentage', 'aggregate', 'subset'],
  api: ['define-graph', 'graph-instance'],
  guides: ['states', 'transformations'],
  harness: { select: false },
} satisfies ExampleMeta
