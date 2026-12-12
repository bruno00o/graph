import {
  defineGraph,
  type EdgeLook,
  edges,
  type GraphInstance,
  type Key,
  mountGraph,
  type NodeLook,
  nodes,
} from '@bruno00o/graph'
import { createSample } from '../shared/data'
import { random } from '../shared/random'
import { messages } from './messages'
import '../shared/overlays.css'

const { items, links } = createSample(400, 640, 6, 13)
const groups = [...new Set(items.map((item) => item.group))].sort()

const changedNode: NodeLook = {
  outline: 'var(--graph-accent)',
  outlineWidth: 3,
  label: { color: 'var(--graph-accent)', weight: 'bold' },
}
const changedEdge: EdgeLook = { stroke: 'var(--graph-accent)', width: 2, flow: true }
const pendingNode: NodeLook = {
  opacity: 0.35,
  badges: { topRight: { text: messages.pending, fill: 'var(--graph-ink-muted)' } },
}

export function mount(container: HTMLElement): GraphInstance {
  const next = random(5)
  const definition = defineGraph({
    marks: [
      edges(links, { source: 'from', target: 'to' }),
      nodes(items, { x: 'x', y: 'y', color: 'group', size: 'weight', label: 'label' }),
    ],
    looks: ['changed', 'loading'],
  })
  const graph = mountGraph(container, {
    definition,
    ariaLabel: messages.graphLabel(items.length, links.length),
  })

  const status = document.createElement('output')
  status.className = 'example-status'

  const update = () => {
    const touched = new Set<Key>()
    for (const item of items) if (next() < 0.04) touched.add(item.id)
    const flowing = links.filter((link) => touched.has(link.from)).map((link) => link.id)
    graph.looks.set('changed', {
      nodes: { keys: touched, look: changedNode },
      edges: { keys: flowing, look: changedEdge },
    })
    status.textContent = messages.updated(touched.size, flowing.length)
  }
  update()

  let timer = 0
  const button = (text: string, onClick: (element: HTMLButtonElement) => void) => {
    const element = document.createElement('button')
    element.type = 'button'
    element.className = 'example-button'
    element.textContent = text
    element.addEventListener('click', () => onClick(element))
    return element
  }
  const stream = button(messages.stream, (element) => {
    if (timer) {
      clearInterval(timer)
      timer = 0
      element.textContent = messages.stream
      return
    }
    timer = window.setInterval(update, 700)
    element.textContent = messages.stop
  })

  let loading = -1
  let loadTimer = 0
  const load = button(messages.load(groups[0] ?? ''), (element) => {
    loading = (loading + 1) % groups.length
    const group = groups[loading] ?? ''
    const keys = items.filter((item) => item.group === group).map((item) => item.id)
    graph.looks.set('loading', { nodes: { keys, look: pendingNode } })
    element.disabled = true
    clearTimeout(loadTimer)
    loadTimer = window.setTimeout(() => {
      graph.looks.clear('loading')
      element.disabled = false
      element.textContent = messages.load(groups[(loading + 1) % groups.length] ?? '')
    }, 1500)
  })

  const actions = document.createElement('div')
  actions.className = 'example-actions'
  actions.append(stream, load)
  container.append(actions, status)
  graph.signal.addEventListener('abort', () => {
    clearInterval(timer)
    clearTimeout(loadTimer)
  })
  return graph
}
