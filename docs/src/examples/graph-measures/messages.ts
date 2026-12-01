export const messages = {
  graphLabel: 'Graph of three hundred nodes in twelve groups',
  modes: {
    component: 'Components',
    core: 'Cores',
    rank: 'Rank',
  },
  summary: (count: number, max: number, top: string) =>
    `${count} components, highest core ${max}, top-ranked node ${top}`,
} as const
