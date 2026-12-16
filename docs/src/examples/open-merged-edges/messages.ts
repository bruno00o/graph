export const messages = {
  graphLabel: (nodes: number, links: number) =>
    `Graph of ${nodes} nodes joined by ${links} links, merged by kind`,
  node: (index: number) => `Node ${index}`,
  kind: (value: string) => `kind ${value}`,
  link: (index: number) => `Link ${index}`,
  panelTitle: 'Open merged edges',
  noneOpen: 'None. Double-click a line to open it.',
  openLine: (kind: string, from: string, to: string) => `${from} and ${to}, ${kind}`,
  openAll: 'Open all',
  closeAll: 'Close all',
  merged: (count: number, kind: string, from: string, to: string) =>
    `${count} links of ${kind} between ${from} and ${to}`,
  member: (name: string, kind: string, from: string, to: string) =>
    `${name}, one link of ${kind} between ${from} and ${to}`,
  single: (name: string, from: string, to: string) => `${name} from ${from} to ${to}`,
} as const
