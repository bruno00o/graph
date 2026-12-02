const number = new Intl.NumberFormat('en-US')

export const messages = {
  graphLabel: (spots: number, links: number) =>
    `Graph of ${number.format(spots)} spots and ${number.format(links)} links, grouped by zoom level`,
  spot: (index: number) => `Spot ${number.format(index)}`,
  group: (count: number) => `${number.format(count)} spots, click to frame them`,
  radius: (pixels: number) => `Radius ${pixels} px`,
} as const
