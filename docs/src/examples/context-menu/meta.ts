import type { ExampleMeta } from '../types'

export default {
  title: 'Context menu',
  description:
    'Right-click a node for a menu pinned next to it, with actions on the node and its neighbors. Right-click the background for actions on the whole graph.',
  hint: 'Right-click a node or the background, or press the Menu key, then pick an action.',
  category: 'interaction',
  order: 70,
  tags: ['Vanilla'],
  keywords: ['popup', 'dropdown'],
  api: ['graph-instance', 'events'],
  guides: [
    'interaction#events',
    'accessibility#open-a-menu',
    'drawing-layers#anchored-html',
    'states#hide-members',
  ],
} satisfies ExampleMeta
