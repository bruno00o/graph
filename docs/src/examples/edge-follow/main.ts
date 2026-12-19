import { defineGraph, edges, type GraphInstance, mountGraph, nodes, raw } from '@bruno00o/graph'
import { messages } from './messages'

interface Spot {
  readonly id: string
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly via?: readonly { x: number; y: number }[]
  readonly over?: readonly string[]
  readonly rank?: number
  readonly label?: string
}

const spot = (id: string, x: number, y: number): Spot => ({ id, x, y })

const spots: Spot[] = [
  spot('a', -300, -140),
  spot('b', 0, -140),
  spot('c', 300, -140),
  spot('d', -300, 140),
  spot('e', 0, 140),
  spot('f', 300, 140),
]

const carriers: Link[] = [
  {
    id: 't1',
    from: 'a',
    to: 'b',
    via: [
      { x: -150, y: -280 },
      { x: 150, y: -280 },
    ],
    label: messages.carrier('A', 'B'),
  },
  { id: 't2', from: 'b', to: 'c', label: messages.carrier('B', 'C') },
  { id: 't3', from: 'c', to: 'f', label: messages.carrier('C', 'F') },
  { id: 't4', from: 'd', to: 'e', label: messages.carrier('D', 'E') },
  { id: 't5', from: 'e', to: 'f', label: messages.carrier('E', 'F') },
]

const followed: Link[] = [
  {
    id: 'line1',
    from: 'a',
    to: 'f',
    over: ['t1', 't2', 't3'],
    rank: 0,
    label: messages.followed('A', 'F'),
  },
  {
    id: 'line1b',
    from: 'a',
    to: 'f',
    over: ['t1', 't2', 't3'],
    rank: 1,
    label: messages.followed('A', 'F'),
  },
  {
    id: 'line2',
    from: 'd',
    to: 'f',
    over: ['t4', 't5'],
    rank: 0,
    label: messages.followed('D', 'F'),
  },
]

const definition = defineGraph({
  marks: [
    edges<Link>(carriers, {
      source: 'from',
      target: 'to',
      waypoints: 'via',
      color: raw(() => 'var(--graph-edge)'),
      width: 9,
      dash: 'dashed',
      label: 'label',
    }),
    edges<Link>(followed, {
      source: 'from',
      target: 'to',
      follow: 'over',
      followLane: { gap: 10, rank: 'rank' },
      color: raw(() => 'var(--graph-cat-5)'),
      width: 3,
      arrow: 'target',
      label: 'label',
    }),
    nodes<Spot>(spots, { x: 'x', y: 'y', size: 30, label: 'id' }),
  ],
})

export function mount(container: HTMLElement): GraphInstance {
  return mountGraph(container, {
    definition,
    ariaLabel: messages.graphLabel(spots.length, carriers.length + followed.length),
  })
}
