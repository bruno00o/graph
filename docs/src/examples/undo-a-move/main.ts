import {
  defineGraph,
  edges,
  type GraphInstance,
  type Key,
  mountGraph,
  nodes,
  type Point,
  type ShapeGeometry,
} from '@bruno00o/graph'
import { shapes } from '@bruno00o/graph/shapes'
import { messages } from './messages'
import { type Path, type Place, paths, places } from './zoo'
import '../shared/overlays.css'
import './undo.css'

type Step = ReadonlyMap<Key, Point>

interface Trace {
  readonly id: string
  readonly geometry: ShapeGeometry
}

const size = 30
const arrows: Readonly<Record<string, Point>> = {
  ArrowLeft: { x: -10, y: 0 },
  ArrowRight: { x: 10, y: 0 },
  ArrowUp: { x: 0, y: -10 },
  ArrowDown: { x: 0, y: 10 },
}

const define = (traces: readonly Trace[]) =>
  defineGraph({
    marks: [
      shapes<Trace>(traces, {
        fill: null,
        stroke: 'var(--graph-ink-muted)',
        strokeWidth: 1.5,
        dash: 'dashed',
        pick: false,
      }),
      edges<Path>(paths, { source: 'from', target: 'to', opacity: 0.6 }),
      nodes<Place>(places, {
        x: 'x',
        y: 'y',
        color: 'kind',
        size,
        label: { text: 'name', size: 14 },
      }),
    ],
    interaction: { select: 'multiple', lasso: true },
    view: { padding: { top: 64, right: 28, bottom: 32, left: 28 } },
  })

function traceOf(key: Key, from: Point, to: Point): Trace[] {
  const distance = Math.hypot(to.x - from.x, to.y - from.y)
  const radius = size / 2
  const ring = { id: `${key} was here`, geometry: { center: from, radius } }
  if (distance <= radius) return [ring]
  const edge = {
    x: from.x + ((to.x - from.x) * radius) / distance,
    y: from.y + ((to.y - from.y) * radius) / distance,
  }
  return [ring, { id: `${key} moved`, geometry: { points: [edge, to] } }]
}

function button(text: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement('button')
  element.type = 'button'
  element.className = 'example-button'
  element.textContent = text
  element.addEventListener('click', onClick)
  return element
}

export function mount(container: HTMLElement): GraphInstance {
  const graph = mountGraph(container, {
    definition: define([]),
    ariaLabel: messages.graphLabel(places.length),
  })
  const done: Step[] = []
  const undone: Step[] = []
  let nudged: Step | undefined
  let dragging = false

  const placesOf = (keys: Iterable<Key>): Step => {
    const now = graph.positions.snapshot()
    return new Map(
      [...keys].flatMap((key) => {
        const point = now.get(key)
        return point ? [[key, point] as const] : []
      }),
    )
  }

  const record = (keys: Iterable<Key>): Step => {
    const step = placesOf(keys)
    done.push(step)
    undone.length = 0
    return step
  }

  const travel = (from: Step[], to: Step[]) => {
    const step = dragging ? undefined : from.pop()
    if (!step) return
    to.push(placesOf(step.keys()))
    graph.positions.set(step, { duration: 300 })
  }
  const undo = () => travel(done, undone)
  const redo = () => travel(undone, done)

  const nudge = (key: Key, by: Point) => {
    const from = graph.positions.snapshot().get(key)
    if (!from) return
    const goesOn = undone.length === 0 && nudged === done.at(-1) && nudged?.has(key)
    if (!goesOn) nudged = record([key])
    graph.positions.set([[key, { x: from.x + by.x, y: from.y + by.y }]])
  }

  const undoButton = button(messages.undo, undo)
  const redoButton = button(messages.redo, redo)
  const left = document.createElement('output')
  left.className = 'undo-left'
  const actions = document.createElement('div')
  actions.className = 'example-actions'
  actions.append(undoButton, redoButton, left)
  container.append(actions)

  const refresh = () => {
    const now = graph.positions.snapshot()
    const last = [...(done.at(-1) ?? [])]
    graph.update({
      definition: define(last.flatMap(([key, from]) => traceOf(key, from, now.get(key) ?? from))),
    })
    undoButton.ariaDisabled = String(done.length === 0)
    redoButton.ariaDisabled = String(undone.length === 0)
    left.textContent = messages.left(done.length)
  }

  graph.on('dragstart', ({ keys }) => {
    dragging = true
    record(keys)
  })
  graph.on('dragend', () => {
    dragging = false
  })
  graph.on('positionchange', refresh)

  container.addEventListener(
    'keydown',
    (event) => {
      const key = event.key.toLowerCase()
      if (event.metaKey || event.ctrlKey) {
        if (key !== 'z' && key !== 'y') return
        event.preventDefault()
        if (key === 'y' || event.shiftKey) redo()
        else undo()
        return
      }
      const by = arrows[event.key]
      const target = graph.focus.get()
      if (!event.altKey || !by || event.target !== graph.element || target?.kind !== 'node') return
      event.preventDefault()
      nudge(target.key, by)
    },
    { signal: graph.signal },
  )

  const arrange = () => {
    record(['cafe', 'playground'])
    graph.positions.set([
      ['cafe', { x: -20, y: 330 }],
      ['playground', { x: 260, y: 385 }],
    ])
    record(['penguins'])
    graph.positions.set([['penguins', { x: 345, y: 235 }]])
  }
  graph.drawn().then(arrange, () => {})

  return graph
}
