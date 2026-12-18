export const messages = {
  graphLabel: (nodes: number, links: number) =>
    `Graph of ${nodes} nodes in three layers and ${links} links`,
  stacked: 'Stacked',
  flat: 'Flat',
  layerNames: { lower: 'Lower', middle: 'Middle', upper: 'Upper' } as Record<string, string>,
} as const
