import type { ExampleMeta } from '../types'

export default {
  title: 'Looks that follow live data',
  description:
    'Two looks drawn over the marks: one marks the nodes that changed in the last update, the other fades a group while it loads. Each update restyles only the elements it names, without reading the items again.',
  hint: 'Press Stream updates and watch the marked nodes move, then load a group.',
  category: 'style',
  order: 115,
  tags: ['Vanilla'],
  keywords: ['highlight changes', 'realtime', 'blink', 'loading state'],
  api: ['define-graph', 'graph-instance'],
  guides: ['looks', 'looks#set-a-look', 'looks#what-a-change-costs'],
} satisfies ExampleMeta
