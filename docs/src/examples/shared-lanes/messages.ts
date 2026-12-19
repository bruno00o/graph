export const messages = {
  graphLabel: (lines: number, sections: number) =>
    `Network of ${lines} lines drawn along ${sections} shared sections`,
  lanes: (on: boolean) => (on ? 'Lanes: on' : 'Lanes: off'),
} as const
