import type { ExampleMeta } from '../types'

export default {
  title: 'Keep nodes in place',
  description:
    'The same groups unfold in two graphs laid out by layers. Without keepPositions, each new group draws everything again. With it, a group opens where its node was and the others stay as close as they can to where they are. The nodes that the last change moved are highlighted and counted.',
  hint: 'Double-click a group, in either graph: it opens in both. Redraw makes a new drawing on the right.',
  category: 'layouts',
  order: 65,
  tags: ['React'],
  keywords: ['stable layout', 'mental map', 'incremental layout', 'expand'],
  api: ['layouts', 'graph-component', 'graph-instance'],
  guides: ['layout#keep-nodes-in-place', 'groups#controlled-folding'],
  thumbnail: { panels: true },
} satisfies ExampleMeta
