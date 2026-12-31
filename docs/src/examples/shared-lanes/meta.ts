import type { ExampleMeta } from '../types'

export default {
  title: 'Lanes over shared sections',
  description:
    'Lines drawn along the sections of a network, each sharing only part of its way with the others. Every section packs the lines that run on it, and lines that run together then split apart sit side by side.',
  hint: 'Drag a stop: the lanes follow while it moves and sort again once it rests.',
  category: 'edges',
  order: 130,
  tags: ['Vanilla'],
  keywords: ['metro map', 'transit', 'parallel lines'],
  api: ['edges'],
  guides: ['marks#follow'],
} satisfies ExampleMeta
