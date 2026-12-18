import type { ExampleMeta } from '../types'

export default {
  title: 'Stacked layers',
  description:
    'The same seven places on three inclined layers, with dotted vertical links between them. The layer separation grows with pitch and reaches its configured gap at 62°.',
  hint: 'Shift+drag from empty space to tilt and rotate. Use PageUp and PageDown, or Home to return to flat.',
  category: 'structure',
  order: 110,
  tags: ['Vanilla'],
  api: ['define-graph', 'tilt', 'graph-instance'],
  guides: ['view#gesture-and-keyboard', 'multilayer'],
} satisfies ExampleMeta
