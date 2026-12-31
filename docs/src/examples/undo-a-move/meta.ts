import type { ExampleMeta } from '../types'

export default {
  title: 'Undo a move',
  description:
    'The plan of a zoo that you arrange by hand. Each drag is one step, whether it moves one place or the whole selection, and a dashed ring shows where Undo would bring it back.',
  hint: 'Drag a place, or Shift and drag the background to select several. Then undo, with the button or Cmd or Ctrl and Z.',
  category: 'interaction',
  order: 82,
  tags: ['Vanilla'],
  keywords: ['redo', 'history', 'revert', 'cancel', 'command pattern'],
  api: ['graph-instance', 'events', 'shapes'],
  guides: ['positions#save-and-restore', 'accessibility#move-a-node'],
  thumbnail: { panels: true },
} satisfies ExampleMeta
