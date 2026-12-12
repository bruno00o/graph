export const messages = {
  graphLabel: (nodes: number, groups: number) => `Graph of ${nodes} nodes in ${groups} groups`,
  mode: (mode: 'relayout' | 'room' | 'push') =>
    mode === 'relayout'
      ? 'After a fold: lay out again'
      : mode === 'room'
        ? 'After a fold: give the room back'
        : 'After a fold: keep the room',
  foldAll: 'Fold all',
  unfoldAll: 'Unfold all',
} as const
