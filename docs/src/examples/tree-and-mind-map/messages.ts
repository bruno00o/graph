export const messages = {
  graphLabel: (nodes: number) => `Tree of ${nodes} boxes, from a root to its smallest branches`,
  shape: (name: string) => `Shape: ${name}`,
  shapes: { mindMap: 'mind map', tree: 'tree' },
  direction: (name: string) => `Direction: ${name}`,
  directions: { right: 'right', down: 'down', left: 'left', up: 'up' },
} as const
