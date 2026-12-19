import { defineGraph, edges, type GraphInstance, mountGraph, nodes } from '@bruno00o/graph'
import { random } from '../shared/random'
import { messages } from './messages'

interface Stop {
  readonly id: string
  readonly x: number
  readonly y: number
}

interface Section {
  readonly id: string
  readonly from: string
  readonly to: string
}

interface Line {
  readonly id: string
  readonly name: string
  readonly from: string
  readonly to: string
  readonly over: readonly string[]
}

const columns = 7
const rows = 5
const step = 120
const next = random(17)

const stopId = (column: number, row: number) => `s${column}-${row}`

const stops: Stop[] = []
for (let column = 0; column < columns; column++) {
  for (let row = 0; row < rows; row++) {
    stops.push({
      id: stopId(column, row),
      x: (column - (columns - 1) / 2) * step + (next() - 0.5) * step * 0.3,
      y: (row - (rows - 1) / 2) * step + (next() - 0.5) * step * 0.3,
    })
  }
}

const sections = new Map<string, Section>()
const sectionBetween = (a: string, b: string): string => {
  const id = a < b ? `${a}:${b}` : `${b}:${a}`
  if (!sections.has(id)) sections.set(id, { id, from: a, to: b })
  return id
}

const lines: Line[] = []
const names = 'ABCDEFGHIJ'
for (let index = 0; index < names.length; index++) {
  let row = Math.floor(next() * rows)
  const first = stopId(0, row)
  let at = first
  const over: string[] = []
  for (let column = 1; column < columns; column++) {
    const turn = next()
    if (turn < 0.25 && row > 0) {
      row--
      const up = stopId(column - 1, row)
      over.push(sectionBetween(at, up))
      at = up
    } else if (turn > 0.75 && row < rows - 1) {
      row++
      const down = stopId(column - 1, row)
      over.push(sectionBetween(at, down))
      at = down
    }
    const ahead = stopId(column, row)
    over.push(sectionBetween(at, ahead))
    at = ahead
  }
  const name = names[index] ?? ''
  lines.push(
    index % 2 === 0
      ? { id: `line-${name}`, name, from: first, to: at, over }
      : { id: `line-${name}`, name, from: at, to: first, over: [...over].reverse() },
  )
}

const shownSections = [...sections.values()]
const reached = new Set(shownSections.flatMap((section) => [section.from, section.to]))
const shownStops = stops.filter((stop) => reached.has(stop.id))

const define = (lanes: boolean) =>
  defineGraph({
    marks: [
      edges<Section>(shownSections, {
        source: 'from',
        target: 'to',
        stroke: 'var(--graph-edge)',
        width: 1,
      }),
      edges<Line>(lines, {
        source: 'from',
        target: 'to',
        follow: 'over',
        followLane: lanes ? { gap: 7 } : undefined,
        color: 'name',
        width: 4,
      }),
      nodes<Stop>(shownStops, {
        x: 'x',
        y: 'y',
        size: 9,
        fill: 'var(--graph-paper)',
        stroke: 'var(--graph-ink)',
        strokeWidth: 1.5,
      }),
    ],
    view: { padding: 48 },
  })

export function mount(container: HTMLElement): GraphInstance {
  let lanes = true
  const graph = mountGraph(container, {
    definition: define(lanes),
    ariaLabel: messages.graphLabel(lines.length, shownSections.length),
  })
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'example-button'
  button.textContent = messages.lanes(lanes)
  button.addEventListener('click', () => {
    lanes = !lanes
    button.textContent = messages.lanes(lanes)
    graph.update({ definition: define(lanes) })
  })
  const actions = document.createElement('div')
  actions.className = 'example-actions'
  actions.append(button)
  container.append(actions)
  return graph
}
