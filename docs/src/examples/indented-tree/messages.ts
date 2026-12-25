export const messages = {
  graphLabel: (nodes: number) => `List of ${nodes} rows, each one further right than its parent`,
  look: (name: string) => `Nodes: ${name}`,
  looks: { boxes: 'boxes', dots: 'dots' },
} as const
