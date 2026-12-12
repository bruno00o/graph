import {
  type AggregateMembers,
  defineGraph,
  edges,
  type GraphInstance,
  mountGraph,
  nodes,
  type TimeSpan,
} from '@bruno00o/graph'
import { force } from '@bruno00o/graph/layouts/force'
import { createTimeline, mountTimeline } from '@bruno00o/graph/timeline'
import { random } from '../shared/random'
import { messages } from './messages'
import '../shared/overlays.css'

interface Item {
  readonly id: string
  readonly label: string
  readonly group: string
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly time: TimeSpan
}

const day = 86_400_000
const start = Date.UTC(2025, 0, 1)
const next = random(47)

const items: Item[] = Array.from({ length: 24 }, (_, index) => ({
  id: `n${index}`,
  label: messages.node(index + 1),
  group: messages.group(index % 3),
}))

const pairs: [string, string][] = []
for (let index = 1; index < items.length; index++) {
  const near = Math.max(0, index - 1 - Math.floor(next() * 4))
  pairs.push([`n${near}`, `n${index}`])
  if (next() < 0.4) pairs.push([`n${Math.floor(next() * index)}`, `n${index}`])
}

const links: Link[] = []
for (const [from, to] of pairs) {
  const busy = Math.floor(next() * 365)
  const count = 4 + Math.floor(next() * 16)
  for (let index = 0; index < count; index++) {
    const offset = Math.round((next() - 0.5) * 160)
    const at = start + Math.min(364, Math.max(0, busy + offset)) * day
    links.push({
      id: `l${links.length}`,
      from,
      to,
      time: { start: at, end: at + (2 + Math.floor(next() * 12)) * day },
    })
  }
}

export function mount(container: HTMLElement): GraphInstance {
  let members: AggregateMembers = 'window'
  const define = () =>
    defineGraph({
      marks: [
        edges(links, {
          source: 'from',
          target: 'to',
          time: 'time',
          merge: { directed: false },
          aggregateMembers: members,
          aggregate: {
            width: (aggregate) => 1 + aggregate.count,
            label: { text: (aggregate) => String(aggregate.count), background: true },
          },
        }),
        nodes(items, { color: 'group', label: 'label' }),
      ],
      layout: force(),
      view: { padding: { top: 64, right: 48, bottom: 150, left: 48 } },
    })

  const graph = mountGraph(container, {
    definition: define(),
    initialTime: { start: start + 90 * day, end: start + 120 * day },
    ariaLabel: messages.graphLabel(items.length, links.length),
  })

  const timeline = createTimeline(graph, { loop: true, speed: 30 * day })
  const bar = mountTimeline(timeline, {
    ariaLabel: messages.timeline,
    labels: messages.timelineLabels,
  })
  bar.element.classList.add('example-timeline')
  container.append(bar.element)

  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'example-button'
  button.setAttribute('aria-pressed', 'true')
  button.textContent = messages.window
  button.addEventListener('click', () => {
    members = members === 'window' ? 'all' : 'window'
    button.setAttribute('aria-pressed', String(members === 'window'))
    button.textContent = members === 'window' ? messages.window : messages.all
    graph.update({ definition: define() })
  })
  const actions = document.createElement('div')
  actions.className = 'example-actions'
  actions.append(button)
  container.append(actions)

  graph.signal.addEventListener('abort', () => timeline.destroy())
  return graph
}
