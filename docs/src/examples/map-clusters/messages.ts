const number = new Intl.NumberFormat('en-US')

export const messages = {
  graphLabel: (places: number, links: number) =>
    `Map of ${number.format(places)} places and ${number.format(links)} links, grouped by zoom level`,
  place: (index: number) => `Place ${number.format(index)}`,
  group: (count: number) => `${number.format(count)} places, click to frame them`,
  crossFade: (on: boolean) => `Cross-fade: ${on ? 'on' : 'off'}`,
} as const
