import { defineGraph, edges, type GraphInstance, mountGraph, nodes } from '@bruno00o/graph'
import { messages } from './messages'
import '../shared/overlays.css'

interface Place {
  readonly id: string
  readonly label: string
  readonly x: number
  readonly y: number
}

interface Route {
  readonly id: string
  readonly from: string
  readonly to: string
}

const columns = [4, 4]
const places: Place[] = columns.flatMap((count, column) =>
  Array.from({ length: count }, (_, row) => ({
    id: `p${column}-${row}`,
    label: messages.place(column * 4 + row + 1),
    x: (column - 0.5) * 420,
    y: (row - (count - 1) / 2) * 120,
  })),
)
const pairs: readonly [string, string, number][] = [
  ['p0-0', 'p1-0', 3],
  ['p0-1', 'p1-1', 4],
  ['p0-2', 'p1-2', 3],
  ['p0-3', 'p1-3', 2],
  ['p0-0', 'p1-1', 2],
  ['p0-2', 'p1-3', 2],
]
const routes: Route[] = pairs.flatMap(([from, to, count]) =>
  Array.from({ length: count }, (_, route) => ({ id: `r${from}-${to}-${route}`, from, to })),
)

const definition = defineGraph({
  marks: [
    edges<Route>(routes, { name: 'routes', source: 'from', target: 'to', merge: true }),
    nodes<Place>(places, { x: 'x', y: 'y', size: 24, label: 'label' }),
  ],
  states: {
    down: {
      edges: {
        stroke: 'var(--graph-cat-3)',
        strokeWidth: 4,
        partial: { opacity: 0.7, strokeWidth: 2 },
      },
    },
  },
  interaction: { select: false },
})

const down = new Set<string>()
const routesOf = (from: string, to: string) =>
  routes.filter((route) => route.from === from && route.to === to).map((route) => route.id)

for (const id of routesOf('p0-0', 'p1-0')) down.add(id)
for (const id of routesOf('p0-1', 'p1-1').slice(0, 1)) down.add(id)

export function mount(container: HTMLElement): GraphInstance {
  const graph = mountGraph(container, {
    definition,
    ariaLabel: messages.graphLabel(places.length, routes.length),
  })
  graph.states.set('down', { edges: [...down] })

  const status = document.createElement('p')
  status.className = 'example-status'
  const show = (keys: readonly string[]) => {
    const downKeys = keys.filter((key) => graph.states.has('down', { kind: 'edge', key }))
    status.textContent = messages.share(downKeys.length, keys.length)
  }
  show(routesOf('p0-1', 'p1-1'))

  graph.on('click', ({ target }) => {
    if (target?.kind !== 'edge') return
    const keys = [...(target.aggregate?.keys ?? [target.key])].map(String)
    for (const key of keys) down.delete(key)
    const held = keys.filter((key) => graph.states.has('down', { kind: 'edge', key })).length
    const count = (held + 1) % (keys.length + 1)
    for (let at = 0; at < count; at++) down.add(keys[at] ?? '')
    graph.states.set('down', { edges: [...down] })
    show(keys)
  })

  const actions = document.createElement('div')
  actions.className = 'example-actions'
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'example-button'
  button.textContent = messages.clear
  button.addEventListener('click', () => {
    down.clear()
    graph.states.set('down', { edges: [] })
    status.textContent = ''
  })
  actions.append(button)
  container.append(status, actions)

  return graph
}
