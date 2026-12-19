export const messages = {
  graphLabel: (nodes: number, edges: number) =>
    `Graph of ${nodes} nodes and ${edges} edges, two of them drawn along the trace of the others`,
  carrier: (from: string, to: string) => `Carrier ${from} to ${to}`,
  followed: (from: string, to: string) => `Followed line ${from} to ${to}`,
} as const
