import {
  defineGraph,
  type ElementKeys,
  edges,
  type GeoPoint,
  type GraphDefinition,
  type GraphDragEvent,
  type GraphInstance,
  type GraphOf,
  type GraphPositionEvent,
  geoToWorld,
  groups,
  type Key,
  type LiveSource,
  type MarkOf,
  type NodeGroup,
  nodes,
  raw,
  worldToGeo,
} from '@bruno00o/graph'
import { createZoomClusters, type FollowedZoomClusters } from '@bruno00o/graph/clusters'
import { force } from '@bruno00o/graph/layouts/force'
import { MapGraph } from '@bruno00o/graph/map/react'
import {
  type Subgraph,
  type SubgraphEdge,
  type SubgraphNode,
  subgraphOf,
} from '@bruno00o/graph/preview'
import { useHoverPreview } from '@bruno00o/graph/preview/react'
import { Graph } from '@bruno00o/graph/react'
import { Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { type Ref, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { followSiteBasemap, siteBasemap } from '../shared/basemap'
import { random } from '../shared/random'
import { messages } from './messages'
import '../shared/overlays.css'
import './stacked.css'

setWorkerUrl(workerUrl)

interface Spot {
  readonly id: string
  readonly label: string
  readonly site: string
  readonly kind: string
  readonly longitude: number
  readonly latitude: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const next = random(97)

const centers: ReadonlyArray<readonly [number, number]> = [
  [-118, 36],
  [-87, 41],
  [-74, 4],
  [-47, -21],
  [-3, 47],
  [14, 51],
  [32, 2],
  [28, -27],
  [55, 25],
  [78, 21],
  [116, 33],
  [139, 36],
]

function around(longitude: number, latitude: number, reach: number): [number, number] {
  const turn = next() * Math.PI * 2
  const distance = Math.sqrt(next()) * reach
  return [longitude + Math.cos(turn) * distance, latitude + Math.sin(turn) * distance * 0.7]
}

const spots: Spot[] = []
const links: Link[] = []
const hubs: string[] = []
let placeCount = 0

function link(from: string, to: string): void {
  if (from !== to) links.push({ id: `l${links.length}`, from, to })
}

for (const [cx, cy] of centers) {
  const placesHere = 3 + Math.floor(next() * 2)
  for (let place = 0; place < placesHere; place++) {
    placeCount++
    const site = String(placeCount)
    const [longitude, latitude] = around(cx, cy, 2.6)
    const count = next() < 0.75 ? 2 + Math.floor(next() * 7) : 1
    const members: string[] = []
    for (let index = 0; index < count; index++) {
      const id = `i${site}.${index}`
      spots.push({
        id,
        label: messages.item(site, index + 1),
        site,
        kind: String.fromCharCode(97 + Math.floor(next() * 4)),
        longitude,
        latitude,
      })
      members.push(id)
      if (index > 0 && next() < 0.4) link(id, members[index - 1] as string)
    }
    hubs.push(members[0] as string)
  }
}
for (const hub of hubs) {
  const count = 1 + Math.floor(next() * 2)
  for (let index = 0; index < count; index++) {
    link(hub, hubs[Math.floor(next() * hubs.length)] as string)
  }
}

interface Options {
  readonly movable: boolean
  readonly wholeStacks: boolean
}

type Zone = FollowedZoomClusters<Spot>['nodes'] extends LiveSource<infer N> ? N : never
type Merged = FollowedZoomClusters<Spot>['edges'] extends LiveSource<infer E> ? E : never

const mergedWidth = (edge: Merged) => Math.min(7, 1 + Math.log2(edge.count))
const mergedMinZoom = (edge: Merged) => edge.minZoom
const mergedMaxZoom = (edge: Merged) => edge.maxZoom
const zoneColor = raw(() => 'var(--graph-cat-1)')
const stackColor = raw(() => 'var(--graph-cat-2)')
const memberColor = raw(() => 'var(--graph-accent)')
const zoneSize = (zone: Zone) => Math.min(56, 12 + 4.5 * Math.log2(zone.count))
const zoneCount = (zone: Zone) => String(zone.count)
const zoneLabel = { text: zoneCount, placement: 'center', size: 11 } as const
const zoneMinZoom = (zone: Zone) => zone.minZoom
const zoneMaxZoom = (zone: Zone) => zone.maxZoom
const stackName = (stack: NodeGroup<Spot>) => messages.site(stack.value)
const stackCount = (stack: NodeGroup<Spot>) => ({ text: String(stack.count) })
const stackBadges = { topRight: stackCount } as const

function defineMap(
  items: Spot[],
  allLinks: Link[],
  clusters: FollowedZoomClusters<Spot>,
  options: Options,
) {
  const dragItems = options.movable
  const dragStacks = options.movable && options.wholeStacks
  return defineGraph({
    marks: [
      edges(clusters.edges, {
        name: 'merged',
        source: 'source',
        target: 'target',
        width: mergedWidth,
        opacity: 0.55,
        minZoom: mergedMinZoom,
        maxZoom: mergedMaxZoom,
      }),
      edges<Link>(allLinks, {
        name: 'links',
        source: 'from',
        target: 'to',
        width: 1,
        opacity: 0.55,
      }),
      nodes(clusters.nodes, {
        name: 'zones',
        x: 'x',
        y: 'y',
        units: 'screen',
        spread: false,
        color: zoneColor,
        size: zoneSize,
        label: zoneLabel,
        minZoom: zoneMinZoom,
        maxZoom: zoneMaxZoom,
      }),
      groups(items, {
        name: 'stacks',
        by: 'site',
        min: 2,
        folded: true,
        drag: dragStacks,
        size: 22,
        color: stackColor,
        label: stackName,
        badges: stackBadges,
        container: { spread: true, gap: 4, drag: dragStacks, fillOpacity: 0.5 },
        minZoom: clusters.minZoom,
      }),
      nodes<Spot>(items, {
        name: 'items',
        longitude: 'longitude',
        latitude: 'latitude',
        size: 12,
        color: 'kind',
        label: 'label',
        drag: dragItems,
        minZoom: clusters.minZoom,
      }),
    ],
    states: {
      target: { outline: 'var(--graph-accent)', outlineWidth: 3 },
    },
  })
}

type Definition = ReturnType<typeof defineMap>
type Marks = MarkOf<Definition>
type Shown = GraphOf<Definition>

const emptySubgraph: Subgraph = { nodes: [], edges: [], more: 0 }
const moreKey = 'more'

const previewEdgeWidth = (edge: SubgraphEdge) => Math.min(6, 1 + Math.log2(edge.count))
const memberLabel = (node: SubgraphNode) => {
  const datum = node.datum
  return typeof datum === 'object' && datum !== null && 'label' in datum
    ? String((datum as { readonly label: unknown }).label)
    : String(node.key)
}
const outsideBadge = (node: SubgraphNode) => {
  if (node.key === moreKey) return { text: `+${node.count}` }
  return node.links > 0 ? { text: String(node.links) } : null
}
const outsideBadges = { topRight: outsideBadge } as const

function previewDefine(sub: Subgraph): GraphDefinition {
  const inside = sub.nodes.filter((node) => !node.outside)
  const outside = sub.nodes.filter((node) => node.outside)
  if (sub.more > 0) {
    outside.push({ key: moreKey, datum: undefined, outside: true, count: sub.more, links: 0 })
  }
  return defineGraph({
    marks: [
      edges(sub.edges, {
        key: 'key',
        source: 'source',
        target: 'target',
        width: previewEdgeWidth,
        opacity: 0.7,
      }),
      nodes(inside, {
        key: 'key',
        size: 14,
        color: memberColor,
        label: memberLabel,
      }),
      nodes(outside, {
        key: 'key',
        size: 9,
        opacity: 0.5,
        badges: outsideBadges,
      }),
    ],
    layout: force(),
    transitions: { layout: 0 },
  })
}

interface Place {
  readonly site: string
  readonly longitude: number
  readonly latitude: number
  readonly id: string
}

function placesOf(items: Spot[]): Place[] {
  const seen = new Map<string, Place>()
  for (const spot of items) {
    if (!seen.has(spot.site)) {
      seen.set(spot.site, {
        site: spot.site,
        longitude: spot.longitude,
        latitude: spot.latitude,
        id: spot.id,
      })
    }
  }
  return [...seen.values()]
}

function stacksOf(items: Spot[]): number {
  const counts = new Map<string, number>()
  for (const spot of items) counts.set(spot.site, (counts.get(spot.site) ?? 0) + 1)
  let stacks = 0
  for (const count of counts.values()) if (count >= 2) stacks++
  return stacks
}

const snapDistance = 24

function assign(ref: Ref<GraphInstance | null>, value: GraphInstance | null): void {
  if (typeof ref === 'function') ref(value)
  else if (ref) ref.current = value
}

function StackPreview({
  graph,
  selection,
  onSelectionChange,
}: {
  readonly graph: Shown
  readonly selection: ElementKeys
  readonly onSelectionChange: (selection: ElementKeys) => void
}) {
  const [inner, setInner] = useState<GraphInstance | null>(null)
  const { state, element } = useHoverPreview({ inner, graph })
  const key = state.target?.kind === 'node' ? state.target.key : null
  const [definition, setDefinition] = useState<GraphDefinition>(() => previewDefine(emptySubgraph))
  useLayoutEffect(() => {
    if (element) element.className = 'stack-preview'
  }, [element])
  useLayoutEffect(() => {
    setDefinition(
      key === null ? previewDefine(emptySubgraph) : previewDefine(subgraphOf(graph, [key])),
    )
  }, [graph, key])
  return element
    ? createPortal(
        <Graph
          ref={setInner}
          definition={definition}
          ariaLabel={messages.previewLabel}
          keepFrame={false}
          selection={selection}
          onSelectionChange={(event) => onSelectionChange(event.selection)}
          style={{ position: 'absolute', inset: 0, display: key === null ? 'none' : 'block' }}
        />,
        element,
      )
    : null
}

export function Example({ ref }: { readonly ref: Ref<GraphInstance | null> }) {
  const host = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const [graph, setGraph] = useState<Shown | null>(null)
  const [items, setItems] = useState(spots)
  const [movable, setMovable] = useState(false)
  const [wholeStacks, setWholeStacks] = useState(false)
  const [selection, setSelection] = useState<ElementKeys>({ nodes: [], edges: [] })
  const [flash, setFlash] = useState('')
  const [zones, setZones] = useState(0)
  const [clusters] = useState(() => createZoomClusters<Spot>({ radius: 60 }))
  const itemsRef = useRef(items)
  itemsRef.current = items
  const graphRef = useRef<Shown | null>(null)
  graphRef.current = graph
  const snapRef = useRef<{ site: string } | null>(null)
  const geoRef = useRef<ReadonlyMap<Key, GeoPoint> | null>(null)
  const soloRef = useRef(placeCount + 1)
  const movedRef = useRef(false)

  useEffect(() => {
    const container = host.current
    if (!container) return
    const created = new MapLibreMap({
      container,
      style: siteBasemap(),
      center: [12, 22],
      zoom: 1.2,
    })
    const unfollow = followSiteBasemap(created)
    setMap(created)
    return () => {
      unfollow()
      created.remove()
      setMap(null)
    }
  }, [])

  useEffect(() => {
    if (!graph) return
    const { stop } = clusters.follow(graph, { nodes: ['items', 'stacks'], edges: 'links' })
    return () => stop()
  }, [graph, clusters])

  useEffect(() => {
    const subscription = clusters.nodes.subscribeChanges(
      (changes) => {
        let delta = 0
        for (const change of changes) {
          if (change.type === 'insert') delta++
          else if (change.type === 'delete') delta--
        }
        if (delta !== 0) setZones((count) => count + delta)
      },
      { includeInitialState: true },
    )
    return () => subscription.unsubscribe()
  }, [clusters])

  useEffect(() => {
    if (!graph) return
    let cancelled = false
    const offView = graph.on('viewchange', ({ origin }) => {
      if (origin === 'user') movedRef.current = true
    })
    clusters
      .settled()
      .then(() => {
        offView()
        if (cancelled || movedRef.current) return
        const view = graph.view.get()
        const middles = clusters.levels.map((level) => level * Math.SQRT2)
        const zoom = middles.filter((middle) => middle <= view.zoom).at(-1) ?? middles[0]
        if (zoom !== undefined) graph.view.set({ ...view, zoom }, { duration: 300 })
      })
      .catch(() => {})
    return () => {
      cancelled = true
      offView()
    }
  }, [graph, clusters])

  const definition = useMemo(
    () => defineMap(items, links, clusters, { movable, wholeStacks }),
    [items, clusters, movable, wholeStacks],
  )

  const onDrag = (event: GraphDragEvent<Marks>) => {
    const current = graphRef.current
    if (!current || !movable || event.keys.length !== 1) {
      snapRef.current = null
      current?.states.clear('target')
      return
    }
    const key = event.keys[0]
    const dragged = itemsRef.current.find((spot) => spot.id === key)
    if (!dragged) return
    let best: { site: string; key: Key; d2: number } | null = null
    for (const place of placesOf(itemsRef.current)) {
      if (place.site === dragged.site) continue
      const screen = current.view.toScreen(
        geoToWorld({ longitude: place.longitude, latitude: place.latitude }),
      )
      const d2 = (screen.x - event.point.x) ** 2 + (screen.y - event.point.y) ** 2
      if (d2 < snapDistance * snapDistance && (best === null || d2 < best.d2)) {
        const pile = current.groups.keyOf('stacks', place.site)
        best = {
          site: place.site,
          key: current.groups.children(pile).length > 0 ? pile : place.id,
          d2,
        }
      }
    }
    snapRef.current = best === null ? null : { site: best.site }
    if (best === null) current.states.clear('target')
    else current.states.set('target', { nodes: [best.key] })
  }

  const onPositionChange = (event: GraphPositionEvent) => {
    if (event.origin === 'drag' && event.geo) geoRef.current = event.geo
  }

  const onDragEnd = (event: GraphDragEvent<Marks>) => {
    const current = graphRef.current
    if (!current || !movable) return
    const snap = snapRef.current
    snapRef.current = null
    current.states.clear('target')
    const geo = geoRef.current
    const single = event.keys.length === 1
    const before = itemsRef.current
    const nextItems = before.map((spot) => ({ ...spot }))
    const indexOf = new Map(nextItems.map((spot, index) => [spot.id, index] as const))
    let solo = soloRef.current
    let changed = false
    let flashText = ''
    for (const key of event.keys) {
      const spot = before.find((item) => item.id === key)
      if (!spot) continue
      const index = indexOf.get(spot.id)
      if (index === undefined) continue
      const world = current.positions.get(key)
      const position = geo?.get(key) ?? (world ? worldToGeo(world) : undefined)
      if (!position) continue
      if (single && snap) {
        const place = placesOf(before).find((candidate) => candidate.site === snap.site)
        nextItems[index] = {
          ...spot,
          longitude: place?.longitude ?? position.longitude,
          latitude: place?.latitude ?? position.latitude,
          site: snap.site,
        }
        flashText = messages.unstacked(
          spot.label,
          messages.site(spot.site),
          messages.site(snap.site),
        )
      } else if (single) {
        const site = String(solo++)
        nextItems[index] = {
          ...spot,
          longitude: position.longitude,
          latitude: position.latitude,
          site,
        }
        flashText = messages.unstacked(spot.label, messages.site(spot.site), messages.site(site))
      } else {
        nextItems[index] = { ...spot, longitude: position.longitude, latitude: position.latitude }
        flashText = messages.movedStack(messages.site(spot.site), event.keys.length)
      }
      changed = true
    }
    soloRef.current = solo
    if (changed) {
      setItems(nextItems)
      setFlash(flashText)
    }
  }

  const keep = useCallback(
    (instance: Shown | null) => {
      setGraph(instance)
      assign(ref, instance)
    },
    [ref],
  )

  const toggleMovable = () => {
    if (movable) setWholeStacks(false)
    setMovable(!movable)
  }

  return (
    <div className="example-graph">
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      {map ? (
        <MapGraph
          map={map}
          definition={definition}
          ariaLabel={messages.graphLabel(spots.length, placeCount)}
          ref={keep}
          selection={selection}
          onSelectionChange={(event) => setSelection(event.selection)}
          onDrag={onDrag}
          onDragEnd={onDragEnd}
          onPositionChange={onPositionChange}
        >
          <div className="example-actions">
            <button
              type="button"
              className="example-button"
              aria-pressed={movable}
              onClick={toggleMovable}
            >
              {messages.movable(movable)}
            </button>
            <button
              type="button"
              className="example-button"
              aria-pressed={wholeStacks}
              disabled={!movable}
              onClick={() => setWholeStacks(!wholeStacks)}
            >
              {messages.wholeStacks(wholeStacks)}
            </button>
          </div>
          <output className="example-status" aria-live="polite">
            {flash || messages.counts(stacksOf(items), zones)}
          </output>
          {graph ? (
            <StackPreview graph={graph} selection={selection} onSelectionChange={setSelection} />
          ) : null}
        </MapGraph>
      ) : null}
    </div>
  )
}
