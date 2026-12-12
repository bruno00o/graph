export const messages = {
  graphLabel: (nodes: number, edges: number) =>
    `Graph of ${nodes} nodes and ${edges} dated links, merged into one line per pair`,
  node: (index: number) => `Node ${index}`,
  group: (index: number) => `Group ${String.fromCharCode(65 + index)}`,
  timeline: 'Timeline of the links',
  timelineLabels: {
    play: 'Play',
    start: 'Start of the window',
    end: 'End of the window',
    window: 'Window',
    range: (start: string, end: string) => `from ${start} to ${end}`,
  },
  window: 'Lines: links in the window',
  all: 'Lines: all links',
} as const
