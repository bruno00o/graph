import { defineGraph, edges, type GraphInstance, nodes, raw } from '@bruno00o/graph'
import { type ZoomClusters, zoomClusters } from '@bruno00o/graph/clusters'
import { mountMapGraph } from '@bruno00o/graph/map'
import { Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { type Ref, useLayoutEffect, useRef, useState } from 'react'
import { followSiteBasemap, siteBasemap } from '../shared/basemap'
import { random } from '../shared/random'
import { messages } from './messages'
import '../shared/overlays.css'

setWorkerUrl(workerUrl)

interface Place {
  readonly id: string
  readonly label: string
  readonly longitude: number
  readonly latitude: number
}

interface Link {
  readonly id: string
  readonly from: string
  readonly to: string
}

const next = random(41)

const centers: ReadonlyArray<readonly [number, number, number]> = [
  [-118, 36, 520],
  [-87, 41, 420],
  [-74, 4, 300],
  [-47, -21, 460],
  [-3, 47, 640],
  [14, 51, 560],
  [32, 2, 260],
  [28, -27, 300],
  [55, 25, 280],
  [78, 21, 620],
  [116, 33, 700],
  [139, 36, 480],
  [146, -34, 240],
]

function around(longitude: number, latitude: number, reach: number): [number, number] {
  const turn = next() * Math.PI * 2
  const distance = Math.sqrt(-2 * Math.log(next() + 1e-9)) * reach
  return [longitude + Math.cos(turn) * distance, latitude + Math.sin(turn) * distance * 0.7]
}

const places: Place[] = []
const links: Link[] = []

function link(from: Place, to: Place): void {
  if (from !== to) links.push({ id: `l${links.length}`, from: from.id, to: to.id })
}

const hubsOfCenter: Place[][] = []
for (const [longitude, latitude, count] of centers) {
  const hubs: Place[] = []
  const hubCount = Math.max(3, Math.round(count / 70))
  for (let hub = 0; hub < hubCount; hub++) {
    const [x, y] = around(longitude, latitude, 2.4)
    const place: Place = {
      id: `p${places.length}`,
      label: messages.place(places.length + 1),
      longitude: x,
      latitude: y,
    }
    places.push(place)
    if (hubs.length > 0) link(place, hubs[Math.floor(next() * hubs.length)] as Place)
    hubs.push(place)
  }
  for (let index = hubCount; index < count; index++) {
    const hub = hubs[Math.floor(next() * hubs.length)] as Place
    const [x, y] = around(hub.longitude, hub.latitude, 0.25 + next() * 0.35)
    const place: Place = {
      id: `p${places.length}`,
      label: messages.place(places.length + 1),
      longitude: x,
      latitude: y,
    }
    places.push(place)
    link(place, hub)
    if (next() < 0.2) link(place, places[places.length - 2 - Math.floor(next() * 4)] as Place)
  }
  hubsOfCenter.push(hubs)
}
for (let index = 0; index < 60; index++) {
  const a = hubsOfCenter[Math.floor(next() * hubsOfCenter.length)] as Place[]
  const b = hubsOfCenter[Math.floor(next() * hubsOfCenter.length)] as Place[]
  link(a[Math.floor(next() * a.length)] as Place, b[Math.floor(next() * b.length)] as Place)
}

function clustersOf(crossFade: boolean): ZoomClusters {
  return zoomClusters(places, links, {
    longitude: 'longitude',
    latitude: 'latitude',
    source: 'from',
    target: 'to',
    crossFade,
  })
}

function definitionOf(clusters: ZoomClusters) {
  return defineGraph({
    marks: [
      edges(clusters.edges, {
        name: 'merged',
        key: 'key',
        source: 'source',
        target: 'target',
        width: raw((edge) => Math.min(7, 1 + Math.log2(edge.count))),
        opacity: 0.55,
        minZoom: (edge) => edge.minZoom,
        maxZoom: (edge) => edge.maxZoom,
      }),
      edges(links, { source: 'from', target: 'to', width: 1, opacity: 0.55 }),
      nodes(clusters.nodes, {
        name: 'groups',
        key: 'key',
        longitude: 'longitude',
        latitude: 'latitude',
        color: raw(() => 'var(--graph-cat-1)'),
        size: raw((group) => Math.min(56, 12 + 4.5 * Math.log2(group.count))),
        label: { text: (group) => String(group.count), placement: 'center', size: 11 },
        minZoom: (group) => group.minZoom,
        maxZoom: (group) => group.maxZoom,
      }),
      nodes(places, {
        name: 'places',
        longitude: 'longitude',
        latitude: 'latitude',
        size: 9,
        minZoom: (place) => clusters.minZoomOf(place.id),
      }),
    ],
    interaction: { select: false },
  })
}

function assign(ref: Ref<GraphInstance | null>, value: GraphInstance | null): void {
  if (typeof ref === 'function') ref(value)
  else if (ref) ref.current = value
}

export function Example({ ref }: { readonly ref: Ref<GraphInstance | null> }) {
  const host = useRef<HTMLDivElement>(null)
  const graph = useRef<GraphInstance | null>(null)
  const [status, setStatus] = useState('')
  const [crossFade, setCrossFade] = useState(true)

  useLayoutEffect(() => {
    const container = host.current
    if (!container) return
    const map = new MapLibreMap({
      container,
      style: siteBasemap(),
      center: [15, 22],
      zoom: 1.3,
    })
    const mounted = mountMapGraph(map, {
      definition: definitionOf(clustersOf(true)),
      ariaLabel: messages.graphLabel(places.length, links.length),
    })
    graph.current = mounted
    assign(ref, mounted)
    mounted.on('pointerenter', ({ target }) => {
      if (target.kind !== 'node') return
      setStatus(target.mark === 'groups' ? messages.group(target.datum.count) : target.datum.label)
    })
    mounted.on('pointerleave', () => setStatus(''))
    mounted.on('click', ({ target }) => {
      if (target?.kind !== 'node' || target.mark !== 'groups') return
      mounted.view.fit({ nodes: target.datum.members, padding: 60, duration: 600 })
    })
    const unfollow = followSiteBasemap(map)
    return () => {
      unfollow()
      mounted.destroy()
      map.remove()
      graph.current = null
      assign(ref, null)
    }
  }, [ref])

  const toggle = () => {
    const chosen = !crossFade
    setCrossFade(chosen)
    graph.current?.update({ definition: definitionOf(clustersOf(chosen)) })
  }

  return (
    <div className="example-graph">
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      <div className="example-actions">
        <button className="example-button" type="button" aria-pressed={crossFade} onClick={toggle}>
          {messages.crossFade(crossFade)}
        </button>
      </div>
      <output className="example-status" aria-live="polite">
        {status}
      </output>
    </div>
  )
}
