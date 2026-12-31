import type { ExampleMeta } from '../types'

export default {
  title: 'Preview a group on hover',
  description:
    'The chapters of a cookbook are folded. Rest the pointer on one: a card opens next to it with a small graph of its recipes and of the chapters they are linked to, and nothing unfolds.',
  hint: 'Rest the pointer on a chapter, or click it to keep its card open. Open the chapter from the card, and double-click its frame to fold it again.',
  category: 'structure',
  order: 85,
  tags: ['Vanilla'],
  keywords: ['tooltip', 'popover', 'peek', 'subgraph', 'collapsed'],
  api: ['preview', 'graph-instance'],
  guides: ['previews#preview-on-hover', 'groups'],
  thumbnail: { panels: true },
} satisfies ExampleMeta
