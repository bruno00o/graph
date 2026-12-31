import type { ExampleMeta } from '../types'

export default {
  title: 'Merged edges in a time window',
  description:
    'Many dated links between a few nodes merge into one line per pair. Each line holds only the links of the window: its width and its count follow the window as it plays, and a pair with no link in the window disappears.',
  hint: 'Press play, then switch to all links to keep every link on each line.',
  category: 'time-and-maps',
  order: 67,
  tags: ['Vanilla'],
  keywords: ['aggregate', 'temporal', 'playback', 'multigraph'],
  api: ['edges', 'timeline'],
  guides: ['transformations#merged-edges-and-the-time-window', 'time#the-time-window'],
} satisfies ExampleMeta
