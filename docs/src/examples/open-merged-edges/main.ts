import { defineGraph, edges, type GraphInstance, mountGraph, nodes } from '@bruno00o/graph'
import { random } from '../shared/random'
import { messages } from './messages'
import '../shared/overlays.css'

interface Spot {
  readonly id: string
  readonly label: string
  readonly x: number
  readonly y: number
}

interface Link {
  readonly id: string
  readonly name: string
  readonly from: string
  readonly to: string
  readonly kind: string
}

interface Aggregate {
  kind: string
  from: string
  to: string
  count: number
}

const kinds = ['A', 'B', 'C']
const pairs: ReadonlyArray<readonly [string, string]> = [
  ['s0', 's1'],
  ['s1', 's2'],
  ['s2', 's3'],
  ['s3', 's4'],
  ['s4', 's5'],
  ['s5', 's6'],
  ['s6', 's7'],
  ['s7', 's0'],
  ['s0', 's2'],
  ['s2', 's4'],
  ['s4', 's6'],
  ['s6', 's0'],
]

const spots: Spot[] = Array.from({ length: 8 }, (_, at) => {
  const angle = (at / 8) * Math.PI * 2 - Math.PI / 2
  return {
    id: `s${at}`,
    label: messages.node(at + 1),
    x: Math.cos(angle) * 240,
    y: Math.sin(angle) * 240,
  }
})

const next = random(11)
const links: Link[] = []
for (const [from, to] of pairs) {
  for (const kind of kinds) {
    if (next() < 0.25) continue
    const count = 2 + Math.floor(next() * 4)
    for (let at = 0; at < count; at++) {
      const forward = next() < 0.7
      links.push({
        id: `l${links.length}`,
        name: messages.link(links.length + 1),
        from: forward ? from : to,
        to: forward ? to : from,
        kind,
      })
    }
  }
}

const nodeLabels = new Map(spots.map((spot) => [spot.id, spot.label]))

export function mount(container: HTMLElement): GraphInstance {
  const graph = mountGraph(container, {
    definition: defineGraph({
      marks: [
        edges<Link>(links, {
          source: 'from',
          target: 'to',
          color: 'kind',
          width: 2.5,
          arrow: 'target',
          label: 'name',
          merge: { by: 'kind', directed: false },
          aggregate: {
            color: (aggregate) => aggregate.value,
            width: (aggregate) => 1.5 + aggregate.count,
            label: { text: (aggregate) => String(aggregate.count), background: true },
          },
        }),
        nodes<Spot>(spots, { x: 'x', y: 'y', size: 30, label: 'label' }),
      ],
      scales: { color: { domain: kinds } },
      interaction: { openMerges: true },
    }),
    ariaLabel: messages.graphLabel(spots.length, links.length),
  })

  const aggregates = new Map<string, Aggregate>()
  for (const link of links) {
    const id = graph.merges.of(link.id)
    if (id === null) continue
    const known = aggregates.get(id)
    if (known) {
      known.count += 1
      continue
    }
    aggregates.set(id, {
      kind: link.kind,
      from: nodeLabels.get(link.from) ?? link.from,
      to: nodeLabels.get(link.to) ?? link.to,
      count: 1,
    })
  }

  const panel = document.createElement('div')
  panel.className = 'example-panel'
  const title = document.createElement('h2')
  title.textContent = messages.panelTitle
  const list = document.createElement('ul')
  const empty = document.createElement('p')
  const render = (open: readonly string[]) => {
    list.replaceChildren(
      ...open.map((id) => {
        const item = document.createElement('li')
        const aggregate = aggregates.get(id)
        item.textContent = aggregate
          ? messages.openLine(messages.kind(aggregate.kind), aggregate.from, aggregate.to)
          : id
        return item
      }),
    )
    empty.textContent = open.length === 0 ? messages.noneOpen : ''
  }
  render(graph.merges.opened())
  graph.on('mergechange', ({ openMerges }) => render(openMerges))
  panel.append(title, list, empty)
  container.append(panel)

  const button = (text: string, onClick: () => void) => {
    const element = document.createElement('button')
    element.type = 'button'
    element.className = 'example-button'
    element.textContent = text
    element.addEventListener('click', onClick)
    return element
  }
  const actions = document.createElement('div')
  actions.className = 'example-actions'
  actions.append(
    button(messages.openAll, () => graph.merges.open([...aggregates.keys()])),
    button(messages.closeAll, () => graph.merges.set([])),
  )
  container.append(actions)

  const status = document.createElement('output')
  status.className = 'example-status'
  container.append(status)
  graph.on('pointerenter', ({ target }) => {
    if (target?.kind !== 'edge') {
      status.textContent = ''
      return
    }
    const merged = target.aggregate
    if (merged) {
      status.textContent = messages.merged(
        merged.count,
        messages.kind(String(merged.value)),
        nodeLabels.get(String(merged.source)) ?? String(merged.source),
        nodeLabels.get(String(merged.target)) ?? String(merged.target),
      )
      return
    }
    const id = graph.merges.of(target.key)
    const aggregate = id === null ? undefined : aggregates.get(id)
    status.textContent = aggregate
      ? messages.member(
          target.datum.name,
          messages.kind(aggregate.kind),
          aggregate.from,
          aggregate.to,
        )
      : messages.single(
          target.datum.name,
          nodeLabels.get(target.datum.from) ?? target.datum.from,
          nodeLabels.get(target.datum.to) ?? target.datum.to,
        )
  })
  graph.on('pointerleave', () => {
    status.textContent = ''
  })

  return graph
}
