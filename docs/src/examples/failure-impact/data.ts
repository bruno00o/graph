import { random } from '../shared/random'
import { messages } from './messages'

export type Kind = 'app' | 'host' | 'switch' | 'rack'

export interface Place {
  readonly id: string
  readonly label: string
  readonly kind: Kind
  readonly parent: string | null
  readonly x: number
  readonly y: number
}

export interface ServiceLink {
  readonly id: string
  readonly name: string
  readonly from: string
  readonly to: string
  readonly over: readonly string[]
}

export interface NetworkLink {
  readonly id: string
  readonly name: string
  readonly from: string
  readonly to: string
  readonly fromPort: string
  readonly toPort: string
  readonly over?: readonly string[]
}

export interface Cable {
  readonly id: string
  readonly name: string
  readonly from: string
  readonly to: string
  readonly fromPort: string
  readonly toPort: string
}

export interface Infrastructure {
  readonly places: Place[]
  readonly services: ServiceLink[]
  readonly links: NetworkLink[]
  readonly cables: Cable[]
}

const machines = [
  { id: 'host-mail', app: 'app-mail', rack: 'rack-a', x: -240, y: -35 },
  { id: 'host-files', app: 'app-files', rack: 'rack-a', x: -130, y: -35 },
  { id: 'host-calendar', app: 'app-calendar', rack: 'rack-b', x: 130, y: -35 },
  { id: 'host-chat', app: 'app-chat', rack: 'rack-b', x: 240, y: -35 },
  { id: 'host-print', app: 'app-print', rack: 'rack-c', x: -250, y: 300 },
  { id: 'host-backup', app: 'app-backup', rack: 'rack-d', x: 185, y: 300 },
] as const

export function createInfrastructure(): Infrastructure {
  const next = random(23)
  const jitter = () => Math.round((next() - 0.5) * 12)

  const apps = messages.apps
  const places: Place[] = [
    {
      id: 'rack-a',
      label: messages.rackName('A'),
      kind: 'rack',
      parent: null,
      x: -185 + jitter(),
      y: -30 + jitter(),
    },
    {
      id: 'rack-b',
      label: messages.rackName('B'),
      kind: 'rack',
      parent: null,
      x: 185 + jitter(),
      y: -30 + jitter(),
    },
    {
      id: 'rack-c',
      label: messages.rackName('C'),
      kind: 'rack',
      parent: null,
      x: -205 + jitter(),
      y: 300 + jitter(),
    },
    {
      id: 'rack-d',
      label: messages.rackName('D'),
      kind: 'rack',
      parent: null,
      x: 185 + jitter(),
      y: 300 + jitter(),
    },
    {
      id: 'sw-1',
      label: messages.switchName(1),
      kind: 'switch',
      parent: 'rack-a',
      x: -185 + jitter(),
      y: 30 + jitter(),
    },
    {
      id: 'sw-2',
      label: messages.switchName(2),
      kind: 'switch',
      parent: 'rack-b',
      x: 185 + jitter(),
      y: 30 + jitter(),
    },
    {
      id: 'sw-3',
      label: messages.switchName(3),
      kind: 'switch',
      parent: 'rack-c',
      x: -150 + jitter(),
      y: 345 + jitter(),
    },
    ...machines.map((machine, index) => ({
      id: machine.id,
      label: messages.hostName(apps[index] ?? machine.id),
      kind: 'host' as Kind,
      parent: machine.rack,
      x: machine.x + jitter(),
      y: machine.y + jitter(),
    })),
    ...machines.map((machine, index) => ({
      id: machine.app,
      label: apps[index] ?? machine.app,
      kind: 'app' as Kind,
      parent: machine.id,
      x: machine.x + jitter(),
      y: machine.y - 46 + jitter(),
    })),
  ]

  const cables: Cable[] = [
    {
      id: 'cab-ab',
      name: messages.cableName(1),
      from: 'rack-a',
      to: 'rack-b',
      fromPort: 'port 12',
      toPort: 'port 3',
    },
    {
      id: 'cab-ac',
      name: messages.cableName(2),
      from: 'rack-a',
      to: 'rack-c',
      fromPort: 'port 14',
      toPort: 'port 6',
    },
    {
      id: 'cab-cb',
      name: messages.cableName(3),
      from: 'rack-c',
      to: 'rack-b',
      fromPort: 'port 2',
      toPort: 'port 7',
    },
    {
      id: 'cab-cd',
      name: messages.cableName(4),
      from: 'rack-c',
      to: 'rack-d',
      fromPort: 'port 9',
      toPort: 'port 4',
    },
  ]

  const links: NetworkLink[] = [
    {
      id: 'lnk-1',
      name: messages.linkName(1),
      from: 'host-mail',
      to: 'sw-1',
      fromPort: 'eth0',
      toPort: 'port 1',
    },
    {
      id: 'lnk-2',
      name: messages.linkName(2),
      from: 'host-files',
      to: 'sw-1',
      fromPort: 'eth0',
      toPort: 'port 2',
    },
    {
      id: 'lnk-3',
      name: messages.linkName(3),
      from: 'host-calendar',
      to: 'sw-2',
      fromPort: 'eth0',
      toPort: 'port 1',
    },
    {
      id: 'lnk-4',
      name: messages.linkName(4),
      from: 'host-chat',
      to: 'sw-2',
      fromPort: 'eth0',
      toPort: 'port 2',
    },
    {
      id: 'lnk-5',
      name: messages.linkName(5),
      from: 'host-print',
      to: 'sw-3',
      fromPort: 'eth0',
      toPort: 'port 1',
    },
    {
      id: 'lnk-10',
      name: messages.linkName(6),
      from: 'host-backup',
      to: 'sw-3',
      fromPort: 'eth0',
      toPort: 'port 2',
      over: ['cab-cd'],
    },
    {
      id: 'lnk-6',
      name: messages.linkName(7),
      from: 'sw-1',
      to: 'sw-2',
      fromPort: 'port 3',
      toPort: 'port 3',
      over: ['cab-ab'],
    },
    {
      id: 'lnk-7',
      name: messages.linkName(8),
      from: 'sw-1',
      to: 'sw-2',
      fromPort: 'port 4',
      toPort: 'port 4',
      over: ['cab-ac', 'cab-cb'],
    },
    {
      id: 'lnk-8',
      name: messages.linkName(9),
      from: 'sw-2',
      to: 'sw-3',
      fromPort: 'port 5',
      toPort: 'port 3',
      over: ['cab-cb'],
    },
  ]

  const labelOf = new Map(places.map((place) => [place.id, place.label]))
  const nameOf = (from: string, to: string) =>
    messages.pair(labelOf.get(from) ?? from, labelOf.get(to) ?? to)

  const services: ServiceLink[] = [
    {
      id: 'svc-1',
      name: nameOf('app-mail', 'app-files'),
      from: 'app-mail',
      to: 'app-files',
      over: ['lnk-1', 'lnk-2'],
    },
    {
      id: 'svc-2',
      name: nameOf('app-mail', 'app-calendar'),
      from: 'app-mail',
      to: 'app-calendar',
      over: ['lnk-1', 'lnk-6', 'lnk-3'],
    },
    {
      id: 'svc-3',
      name: nameOf('app-files', 'app-chat'),
      from: 'app-files',
      to: 'app-chat',
      over: ['lnk-2', 'lnk-7', 'lnk-4'],
    },
    {
      id: 'svc-4',
      name: nameOf('app-calendar', 'app-print'),
      from: 'app-calendar',
      to: 'app-print',
      over: ['lnk-3', 'lnk-8', 'lnk-5'],
    },
  ]

  return { places, services, links, cables }
}
