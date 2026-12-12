const numbers = new Intl.NumberFormat('en-US')

export const messages = {
  graphLabel: (nodes: number, edges: number) =>
    `Graph of ${numbers.format(nodes)} nodes and ${numbers.format(edges)} edges where the latest updates stand out`,
  stream: 'Stream updates',
  stop: 'Stop updates',
  load: (group: string) => `Load group ${group}`,
  loaded: 'Loaded',
  pending: 'Loading',
  updated: (nodes: number, edges: number) =>
    `${numbers.format(nodes)} nodes and ${numbers.format(edges)} edges in the last update`,
} as const
