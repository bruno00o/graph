export const messages = {
  graphLabel: (keep: boolean) => `Groups in layers, ${keep ? 'with' : 'without'} keepPositions`,
  title: (keep: boolean) => (keep ? 'With keepPositions' : 'Without keepPositions'),
  hint: 'Double-click a group',
  moved: (count: number, total: number) => `${count} of ${total} nodes moved`,
  unfold: 'Unfold a group',
  redraw: 'Redraw',
  restart: 'Start over',
} as const
