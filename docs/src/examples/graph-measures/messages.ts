export const messages = {
  graphLabel: 'Graph of three hundred nodes in twelve groups',
  modes: {
    component: 'Components',
    community: 'Communities',
    core: 'Cores',
    rank: 'Rank',
  },
  summary: (parts: number, dense: number, max: number, top: string) =>
    `${parts} components, ${dense} communities, highest core ${max}, top-ranked node ${top}`,
} as const
