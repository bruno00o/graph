export const messages = {
  graphLabel: (items: number, places: number) => `Map of ${items} items at ${places} places`,
  previewLabel: 'Items inside the hovered stack',
  site: (value: unknown) => `Site ${String(value)}`,
  item: (site: string, index: number) => `Item ${site}.${index}`,
  movable: (on: boolean) => `Movable nodes: ${on ? 'on' : 'off'}`,
  wholeStacks: (on: boolean) => `Move whole stacks: ${on ? 'on' : 'off'}`,
  counts: (stacks: number, groups: number) => `${stacks} stacks, ${groups} zoom groups`,
  unstacked: (label: string, from: string, to: string) => `${label} left ${from} for ${to}`,
  movedStack: (site: string, count: number) => `${site} moved with its ${count} items`,
} as const
