import { defineGraph, edges, type Key, nodes, raw } from '@bruno00o/graph'
import { layers } from '@bruno00o/graph/layouts'
import { Graph, type GraphInstance, useGraph, useGraphState } from '@bruno00o/graph/react'
import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { createSteps, type Item, type Link, shownKeys } from './data'
import { messages } from './messages'
import '../shared/overlays.css'
import './keep.css'

const { items, links, groups } = createSteps(69)
const order = ['E', 'B', 'F', 'D', 'A', 'C']
const start: readonly Key[] = groups.filter((group) => group !== 'A' && group !== 'C')
const area = { x: 0, y: 20, width: 500, height: 640 }

const define = (keepPositions: boolean) =>
  defineGraph({
    marks: [
      edges<Link>(links, { source: 'from', target: 'to', arrow: 'target', opacity: 0.6 }),
      nodes<Item>(items, {
        parent: 'parent',
        label: { text: 'label', size: 18 },
        size: 18,
        container: { padding: 10 },
        shape: raw((item) => (item.label ? 'square' : 'circle')),
      }),
    ],
    states: { moved: { fill: 'var(--graph-cat-2)' } },
    layout: layers({ keepPositions, nodeSpacing: 10, layerSpacing: 26 }),
    view: { autoFit: 'never' },
  })

const definitions = [define(false), define(true)] as const

type Instance = GraphInstance<'moved'>
type Moves = readonly [count: number, total: number]

function Frame() {
  const graph = useGraph()
  const width = useGraphState((state) => state.width)
  const height = useGraphState((state) => state.height)
  useLayoutEffect(() => {
    if (!width || !height) return
    const zoom = Math.min(width / area.width, height / area.height)
    graph.view.set({ x: area.x, y: area.y, zoom })
  }, [graph, width, height])
  return null
}

function watchMoves(graph: Instance, before: readonly Key[], after: readonly Key[]) {
  const places = graph.positions.snapshot()
  const kept = new Set(after)
  const seen = before.filter((key) => kept.has(key))
  return async (): Promise<Moves> => {
    await graph.settled()
    const now = graph.positions.snapshot()
    const moved = seen.filter((key) => {
      const from = places.get(key)
      const to = now.get(key)
      return from && to && Math.hypot(to.x - from.x, to.y - from.y) > 8
    })
    graph.states.set('moved', { nodes: moved })
    return [moved.length, seen.length]
  }
}

function Steps({ ref, onRestart }: { ref: Ref<GraphInstance | null>; onRestart: () => void }) {
  const [folded, setFolded] = useState(start)
  const [moves, setMoves] = useState<readonly (Moves | null)[]>([null, null])
  const [left, setLeft] = useState<Instance | null>(null)
  const [right, setRight] = useState<Instance | null>(null)
  const pending = useRef<(() => Promise<Moves>)[]>([])
  useImperativeHandle<GraphInstance | null, GraphInstance | null>(ref, () => right, [right])

  const change = (next: readonly Key[]) => {
    const before = shownKeys(items, folded)
    const after = shownKeys(items, next)
    pending.current = [left, right].flatMap((graph) =>
      graph ? [watchMoves(graph, before, after)] : [],
    )
    setFolded(next)
  }

  useEffect(() => {
    if (folded === start) return
    let current = true
    Promise.all(pending.current.map((finish) => finish())).then(
      (result) => current && setMoves(result),
      () => {},
    )
    return () => {
      current = false
    }
  }, [folded])

  const redraw = async () => {
    if (!right) return
    const shown = shownKeys(items, folded)
    const finish = watchMoves(right, shown, shown)
    if (!(await right.layout.run())) return
    const result = await finish()
    setMoves(([first = null]) => [first, result])
  }

  const next = order.find((key) => folded.includes(key) && shownKeys(items, folded).includes(key))
  return (
    <div className="keep">
      <div className="keep-actions">
        <button
          type="button"
          className="example-button"
          disabled={next === undefined}
          onClick={() => change(folded.filter((key) => key !== next))}
        >
          {messages.unfold}
        </button>
        <button type="button" className="example-button" onClick={redraw}>
          {messages.redraw}
        </button>
        <button type="button" className="example-button" onClick={onRestart}>
          {messages.restart}
        </button>
      </div>
      {definitions.map((definition, index) => {
        const keep = index === 1
        const move = moves[index]
        return (
          <section key={messages.title(keep)} className="keep-side">
            <header className="keep-header">
              <strong>{messages.title(keep)}</strong>
              <output>{move ? messages.moved(...move) : messages.hint}</output>
            </header>
            <Graph
              ref={keep ? setRight : setLeft}
              className="keep-graph"
              definition={definition}
              ariaLabel={messages.graphLabel(keep)}
              folded={folded}
              onFoldChange={(event) => change(event.folded)}
            >
              <Frame />
            </Graph>
          </section>
        )
      })}
    </div>
  )
}

export function Example({ ref }: { readonly ref: Ref<GraphInstance | null> }) {
  const [round, setRound] = useState(0)
  return <Steps key={round} ref={ref} onRestart={() => setRound(round + 1)} />
}
