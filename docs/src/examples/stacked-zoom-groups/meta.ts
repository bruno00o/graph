import type { ExampleMeta } from '../types'

export default {
  title: 'Stacked places and zoom groups',
  description:
    'Places that share their exact coordinates, stacked by groups() with a count badge and grouped again by zoom above the stacks. Double-click a stack to unfold it into a ring, hover a folded stack for a preview of its items, and with Movable nodes on, drag an item out of a ring or a whole stack to another place, where it snaps within 24 pixels.',
  hint: 'Zoom in and out, double-click a stack, hover a folded stack, then turn Movable nodes on and drag an item to a nearby place.',
  category: 'time-and-maps',
  order: 200,
  tags: ['React'],
  keywords: ['spiderfy', 'clustering', 'overlapping markers', 'popover'],
  api: ['groups', 'nodes', 'edges', 'zoom-clusters', 'preview', 'use-hover-preview', 'map-graph'],
  guides: [
    'zoom#stacks-of-groups',
    'previews',
    'groups',
    'positions#nodes-at-one-place',
    'drawing-layers#anchored-html',
    'map',
  ],
  thumbnail: { panels: true },
} satisfies ExampleMeta
