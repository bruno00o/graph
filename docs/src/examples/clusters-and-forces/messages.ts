const number = new Intl.NumberFormat('en-US')

export const messages = {
  graphLabel: (count: number, links: number) =>
    `Graph of ${number.format(count)} nodes and ${number.format(links)} links, laid out with forces and grouped by zoom level`,
  node: (index: number) => `Node ${number.format(index)}`,
  group: (count: number) => `${number.format(count)} nodes, click to frame them`,
  layOut: 'Lay out again',
  grow: 'Add 60 nodes',
  groups: (count: number) => `${number.format(count)} groups`,
  waiting: 'Groups follow the layout',
} as const
