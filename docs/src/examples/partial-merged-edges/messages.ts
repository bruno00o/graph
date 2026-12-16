const speed = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

export const messages = {
  graphLabel: (places: number, routes: number) =>
    `Graph of ${places} places in two columns, linked by ${routes} routes merged into one line per pair`,
  place: (index: number) => `Place ${index}`,
  clear: 'Clear the state',
  share: (down: number, of: number) => `${speed.format(down)} of ${speed.format(of)} routes down`,
} as const
