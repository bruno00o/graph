export const messages = {
  graphLabel: (nodes: number, edges: number) =>
    `Directed graph of ${nodes} nodes and ${edges} edges in layers`,
  toggle: (constrained: boolean) =>
    constrained ? 'Edge constraints: on' : 'Edge constraints: off',
} as const
