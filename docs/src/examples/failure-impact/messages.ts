function count(value: number, one: string, other: string): string {
  return `${value} ${value === 1 ? one : other}`
}

export const messages = {
  kinds: {
    app: 'Application',
    host: 'Machine',
    switch: 'Switch',
    rack: 'Rack',
  } satisfies Record<'app' | 'host' | 'switch' | 'rack', string>,
  layers: {
    services: 'Service connections',
    network: 'Network links',
    cabling: 'Cables',
  } satisfies Record<'services' | 'network' | 'cabling', string>,
  layerShort: {
    services: 'Services',
    network: 'Links',
    cabling: 'Cables',
  } satisfies Record<'services' | 'network' | 'cabling', string>,
  apps: ['Mail', 'Files', 'Calendar', 'Chat', 'Print', 'Backup'],
  hostName: (app: string) => `${app} server`,
  switchName: (order: number) => `Switch ${order}`,
  rackName: (letter: string) => `Rack ${letter}`,
  linkName: (order: number) => `Link ${order}`,
  cableName: (order: number) => `Cable ${order}`,
  graphLabel: (nodes: number, edges: number) =>
    `Graph of ${count(nodes, 'node', 'nodes')} and ${count(edges, 'edge', 'edges')} in three layers`,
  hint: 'Click an edge to light what carries it and what it carries. Switch to Cut, then click a cable to drop everything it carries. Double-click a merged line to open the links it merges.',
  mode: (cutting: boolean) => (cutting ? 'Mode: Cut' : 'Mode: Inspect'),
  restore: 'Restore',
  pair: (from: string, to: string) => `${from} and ${to}`,
  service: (name: string, over: number) =>
    `${name} rides on ${count(over, 'network link', 'network links')}`,
  link: (name: string, over: number, load: number) =>
    `${name} rides on ${count(over, 'cable', 'cables')} and carries ${count(load, 'connection', 'connections')}`,
  cable: (name: string, load: number) =>
    `${name} carries ${count(load, 'network link', 'network links')}`,
  merged: (total: number) => `${count(total, 'link', 'links')} merged into one line`,
  impactTitle: 'Outage impact',
  impactEmpty: 'Nothing cut yet. Switch to Cut and click a cable.',
  impactSummary: (cables: number, links: number, services: number) =>
    `${count(cables, 'cable', 'cables')} cut, ${count(links, 'link', 'links')} down, ${count(services, 'service', 'services')} affected`,
  impactNone: 'No service is affected.',
  impactServices: 'Services affected',
  impactBundle: (down: number, total: number) => `${down} of ${total} links down`,
} as const
