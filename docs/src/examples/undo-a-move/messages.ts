export const messages = {
  graphLabel: (places: number) => `Plan of a zoo with ${places} places, linked by paths`,
  undo: 'Undo',
  redo: 'Redo',
  left: (count: number) =>
    count === 0 ? 'Nothing to undo' : `${count} ${count === 1 ? 'move' : 'moves'} to undo`,
} as const
