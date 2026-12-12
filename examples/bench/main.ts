import {
  defineGraph,
  edges,
  groups,
  type HistorySource,
  type HistoryValues,
  hull,
  type LiveSource,
  mountGraph,
  nodes,
  raw,
  type ShapeGeometry,
  type ShapeOptions,
  type SourceChange,
} from '@bruno00o/graph'
import { zoomClusters } from '@bruno00o/graph/clusters'
import { createShapeEditor, mountShapeEditor, type ShapeEdit } from '@bruno00o/graph/editor'
import { historyFrom } from '@bruno00o/graph/history'
import { type ForceEngine, force } from '@bruno00o/graph/layouts/force'
import { shapes } from '@bruno00o/graph/shapes'
import { createTimeline, mountTimeline } from '@bruno00o/graph/timeline'
import {
  createCommunities,
  createSample,
  type Item,
  type Link,
  spreadInTime,
  type TimedItem,
  type TimedLink,
} from '../shared/data'
import { formatNumber, messages } from '../shared/messages'
import { createPage } from '../shared/page'

const params = new URLSearchParams(location.search)
const nodeCount = Number(params.get('nodes') ?? 50_000)
const edgeCount = Number(params.get('edges') ?? 100_000)
const engines: readonly ForceEngine[] = ['auto', 'gpu', 'cpu']
const engine = engines.find((value) => value === params.get('layout'))
const levels = params.get('multilevel')
const multilevel = levels === 'off' ? false : levels === 'on' ? true : 'auto'
const untangle = params.get('untangle') === 'off' ? false : undefined
const flow = params.has('flow')
const decor = params.has('decor')
const screen = params.has('screen') || params.has('sizescale')
const sizeScale = params.has('sizescale')
  ? { growth: Number(params.get('sizescale')) || 1.3 }
  : null
const timed = params.has('time')
const periods = Math.max(1, Number(params.get('periods') ?? 1))
const split = params.has('ends')
const boxed = params.has('box')
const stack = Number(params.get('stack') ?? 0)
const spread = !params.has('nospread')
const bends = Number(params.get('waypoints') ?? 0)
const merging = params.get('merge')
const twoWay = Number(params.get('twoway') ?? 0.5)
const pairCount = Number(params.get('pairs') ?? 0)
const memberMode = params.get('members') === 'window' ? 'window' : 'all'
const day = 86_400_000
const pairStart = Date.UTC(2026, 0, 1)
const shapeCount = Number(params.get('shapes') ?? 0)
const shapePoints = Math.max(3, Number(params.get('points') ?? 50))
const shapeParts = params.get('parts') ?? 'both'
const shapeLabels = params.has('shapelabels')
const shapeColor = params.get('shapecolor')
const smoothOutline = params.get('outline') === 'smooth'
const pinCount = Number(params.get('pinned') ?? 0)
const editing = params.has('edit')
const badgeKind = params.get('badges')
const stateBadges = params.has('statebadges')
const halo = params.get('halo')
const ordering = params.get('order')
const journalSize = Number(params.get('history') ?? 0)
const attachJournal = !params.has('nohistory')
const journalInto = params.has('into')
const journalBefore = params.has('before')
const hour = 3_600_000
const journalStart = Date.UTC(2026, 0, 1)
const hullCount = Number(params.get('hulls') ?? 0)
const hullLabels = params.has('hulllabels')
const shrinking = params.has('shrink')
const elastic = params.has('elastic')
const clustered = params.has('clusters')
const counting = params.has('countchange')
const looking = params.has('looks')
const refreshed = new Set<string>()
const icon = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="9" r="4" fill="black"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7z" fill="black"/></svg>')}`

const rankOf = (item: Item | TimedItem) => (item as { rank?: number }).rank ?? 0

const nativeFrame = window.requestAnimationFrame.bind(window)
const frameCosts: number[] = []
window.requestAnimationFrame = (callback) =>
  nativeFrame((time) => {
    const start = performance.now()
    callback(time)
    frameCosts.push(performance.now() - start)
  })

const nextFrame = () => new Promise<number>((resolve) => nativeFrame(resolve))

const started = performance.now()
const sample = engine ? createCommunities(nodeCount, edgeCount) : createSample(nodeCount, edgeCount)
const history = timed ? spreadInTime(sample) : null
const flatItems: readonly (Item | TimedItem)[] = stacked(history?.items ?? sample.items)
const items: readonly (Item | TimedItem)[] = journalInto
  ? flatItems.map((item) => ({ ...item, data: { weight: item.weight, group: item.group } }))
  : flatItems
type Inside = { readonly data: { readonly weight: number; readonly group: string } }
const links: readonly (Link | TimedLink)[] =
  pairCount > 0 ? paired(sample.links) : backwards(history?.links ?? sample.links)
const winding = bends > 0 ? windingRoutes(items, links, bends) : null
const zones = shapeCount > 0 ? scatteredZones(items, shapeCount, shapePoints) : []
type Zone = (typeof zones)[number]
const live = editing ? liveZones([...zones, bigZone(items)]) : null
const pins = Array.from({ length: Math.min(pinCount, items.length) }, (_, index) => ({
  id: `p${index}`,
  node: items[index]?.id ?? '',
  geometry: { center: { x: 0, y: 0 }, radius: 24, inner: 12 },
}))
const journal = journalOf(items, journalSize)
const generated = performance.now()
const clusters = clustered ? zoomClusters(items, links, { source: 'from', target: 'to' }) : null
const grouped = performance.now()

function journalOf(list: readonly (Item | TimedItem)[], count: number) {
  let seed = 41
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  const groupNames = [...new Set(list.slice(0, 1000).map((item) => item.group))]
  return Array.from({ length: count }, (_, index) => {
    const item = list[Math.floor(next() * list.length)] as Item | TimedItem
    const time = journalStart + Math.floor(next() * 30 * 24) * hour
    const values =
      index % 2 === 0
        ? { weight: list[Math.floor(next() * list.length)]?.weight ?? item.weight }
        : { group: groupNames[Math.floor(next() * groupNames.length)] ?? item.group }
    if (!journalBefore) return { key: item.id, time, values }
    const before =
      index % 2 === 0
        ? { weight: list[Math.floor(next() * list.length)]?.weight ?? item.weight }
        : { group: groupNames[Math.floor(next() * groupNames.length)] ?? item.group }
    return { key: item.id, time, values, before }
  })
}

const journalHistory = (): HistorySource<HistoryValues<Item>> =>
  journalInto || journalBefore
    ? (historyFrom(journal, {
        ...(journalInto ? { into: 'data' } : {}),
        ...(journalBefore ? { before: 'before' as const } : {}),
      }) as unknown as HistorySource<HistoryValues<Item>>)
    : historyFrom(journal)
let nodeHistory = journal.length > 0 && attachJournal ? journalHistory() : null

function scatteredZones(
  list: readonly (Item | TimedItem)[],
  count: number,
  points: number,
): { id: string; geometry: ShapeGeometry; rank: number }[] {
  let seed = 17
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  const reach = Math.sqrt(list.length) * 2.5
  return Array.from({ length: count }, (_, index) => {
    const center = list[Math.floor(next() * list.length)] ?? { x: 0, y: 0 }
    const radius = reach * (0.4 + next())
    const coast = smoothOutline ? coastline(points, next) : null
    const ring = Array.from({ length: points }, (_, k) => {
      const angle = ((k + (coast ? 0 : 0.5 * next())) / points) * Math.PI * 2
      const distance = radius * (coast ? (coast[k] ?? 1) : 0.6 + 0.4 * next())
      return [center.x + Math.cos(angle) * distance, center.y + Math.sin(angle) * distance] as const
    })
    return { id: `z${index}`, geometry: { rings: [ring] }, rank: next() }
  })
}

function bigZone(list: readonly (Item | TimedItem)[]): Zone {
  let seed = 29
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  const coast = coastline(5000, next)
  const reach = Math.sqrt(list.length) * 6
  const ring = Array.from({ length: 5000 }, (_, k) => {
    const angle = (k / 5000) * Math.PI * 2
    const distance = reach * (coast[k] ?? 1)
    return [Math.cos(angle) * distance, Math.sin(angle) * distance] as const
  })
  return { id: 'big', geometry: { rings: [ring] }, rank: 0.999 }
}

function liveZones(list: readonly Zone[]): LiveSource<Zone> & {
  readonly rows: Map<string, Zone>
  write(changes: readonly SourceChange<Zone>[]): void
} {
  const rows = new Map(list.map((zone) => [zone.id, zone]))
  const listeners = new Set<(changes: readonly SourceChange<Zone>[]) => void>()
  return {
    rows,
    subscribeChanges(callback, options) {
      listeners.add(callback)
      if (options?.includeInitialState) {
        callback([...rows].map(([key, value]) => ({ type: 'insert', key, value })))
      }
      return { unsubscribe: () => listeners.delete(callback) }
    },
    write(changes) {
      for (const change of changes) {
        if (change.type === 'delete') rows.delete(String(change.key))
        else rows.set(String(change.key), change.value)
      }
      for (const listener of [...listeners]) listener(changes)
    },
  }
}

function coastline(points: number, next: () => number): Float64Array {
  let size = 8
  while (size < points) size *= 2
  const height = new Float64Array(size)
  for (let k = 0; k < 8; k++) height[(k * size) / 8] = (next() - 0.5) * 0.4
  let amplitude = 0.2
  for (let step = size / 8; step > 1; step /= 2) {
    for (let k = 0; k < size; k += step) {
      const a = height[k] ?? 0
      const b = height[(k + step) % size] ?? 0
      height[k + step / 2] = (a + b) / 2 + (next() - 0.5) * amplitude
    }
    amplitude *= 0.55
  }
  return Float64Array.from({ length: points }, (_, k) => {
    const at = (k / points) * size
    const low = Math.floor(at)
    const t = at - low
    return 0.8 + (height[low] ?? 0) * (1 - t) + (height[(low + 1) % size] ?? 0) * t
  })
}

function windingRoutes(
  list: readonly (Item | TimedItem)[],
  edgeList: readonly (Link | TimedLink)[],
  inner: number,
): Map<string, [number, number][]> {
  const at = new Map(list.map((item) => [item.id, item]))
  const routes = new Map<string, [number, number][]>()
  edgeList.forEach((link, index) => {
    const from = at.get(link.from)
    const to = at.get(link.to)
    if (!from || !to) return
    const dx = to.x - from.x
    const dy = to.y - from.y
    const waves = 1 + (index % 3)
    const points: [number, number][] = []
    for (let k = 1; k <= inner; k++) {
      const u = k / (inner + 1)
      const lift = Math.sin(u * Math.PI * waves) * 0.12
      points.push([from.x + dx * u - dy * lift, from.y + dy * u + dx * lift])
    }
    routes.set(link.id, points)
  })
  return routes
}

function paired(list: readonly Link[]): readonly TimedLink[] {
  let seed = 23
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  return list.map((link, index) => {
    const pair = list[index % pairCount] ?? link
    const start = pairStart + Math.floor(next() * 89) * day
    const end = start + (1 + Math.floor(next() * 10)) * day
    return { ...link, from: pair.from, to: pair.to, start, end }
  })
}

function backwards(list: readonly (Link | TimedLink)[]): readonly (Link | TimedLink)[] {
  if (!merging) return list
  const every = Math.max(1, Math.round(1 / twoWay))
  const reversed = list
    .filter((_, index) => index % every === 0)
    .map((link) => ({ ...link, id: `${link.id}~`, from: link.to, to: link.from }))
  return [...list, ...reversed]
}

function periodsOf(start: number, end: number | null) {
  const last = end ?? (history?.end ?? start) + 1
  const piece = (last - start) / (periods * 2 - 1)
  return Array.from({ length: periods }, (_, at) => ({
    start: start + Math.floor(piece * at * 2),
    end: at === periods - 1 ? end : start + Math.floor(piece * (at * 2 + 1)),
  }))
}

const spanOf = (element: Item | TimedItem | Link | TimedLink) =>
  'start' in element
    ? periods > 1 && !('from' in element)
      ? periodsOf(element.start, element.end)
      : { start: element.start, end: element.end }
    : null

function stacked(list: readonly (Item | TimedItem)[]): readonly (Item | TimedItem)[] {
  if (!(stack > 0)) return list
  return list.map((item, index) => {
    if (index >= stack) return item
    const first = list[index - (index % 4)] ?? item
    return { ...item, x: first.x, y: first.y }
  })
}

const zoneOptions: Omit<ShapeOptions<Zone>, 'key'> = {
  ...(shapeColor === 'category'
    ? { color: (zone: (typeof zones)[number]) => Math.floor(zone.rank * 8) }
    : shapeColor === 'sequential'
      ? { color: 'rank' as const, scales: { color: { type: 'sequential' as const } } }
      : {
          fill: (zone: (typeof zones)[number]) =>
            shapeParts === 'stroke' ? null : `var(--graph-cat-${1 + Math.floor(zone.rank * 8)})`,
        }),
  ...(shapeParts === 'fill' ? { stroke: null } : {}),
  ...(shapeParts === 'none' ? { fill: null, strokeWidth: 0 } : {}),
  opacity: 0.25,
  order: 'rank',
  ...(shapeLabels ? { label: (zone: (typeof zones)[number]) => zone.id } : {}),
}

function hullCell(list: readonly (Item | TimedItem)[], count: number) {
  const side = Math.max(1, Math.round(Math.sqrt(count)))
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const item of list) {
    left = Math.min(left, item.x)
    right = Math.max(right, item.x)
    top = Math.min(top, item.y)
    bottom = Math.max(bottom, item.y)
  }
  const width = (right - left) / side || 1
  const height = (bottom - top) / side || 1
  return (item: Item | TimedItem) => {
    const column = Math.min(side - 1, Math.floor((item.x - left) / width))
    const row = Math.min(side - 1, Math.floor((item.y - top) / height))
    return row * side + column
  }
}

const define = (nodeData: readonly (Item | TimedItem)[], zoneData: typeof zones = zones) => {
  const nodeMark = nodes<Item | TimedItem>(nodeData, {
    ...(engine ? {} : { x: 'x', y: 'y' }),
    ...(timed ? { time: spanOf } : {}),
    ...(screen ? { units: 'screen' as const } : {}),
    ...(sizeScale ? { sizeScale } : {}),
    color: journalInto ? (item) => (item as unknown as Inside).data.group : 'group',
    size: journalInto ? (item) => (item as unknown as Inside).data.weight : 'weight',
    label: 'label',
    ...(nodeHistory ? { history: nodeHistory } : {}),
    ...(boxed ? { shape: 'box' as const } : {}),
    ...(looking
      ? {
          fill: (item: Item) => (refreshed.has(item.id) ? 'var(--graph-accent)' : (null as never)),
          outline: (item: Item) => (refreshed.has(item.id) ? 'var(--graph-ink)' : null),
        }
      : {}),
    ...(ordering === 'rank' ? { order: rankOf } : {}),
    ...(clusters ? { minZoom: (item: Item) => clusters.minZoomOf(item.id) } : {}),
    ...(badgeKind === 'image'
      ? { badges: { topRight: () => ({ image: { src: icon, color: 'white' } }) } }
      : badgeKind === 'dot'
        ? { badges: { topRight: () => ({}) } }
        : {}),
    ...(decor
      ? {
          outline: (item) => (item.weight > 20 ? 'var(--graph-accent)' : null),
          image: (item) =>
            item.weight % 3 === 0 ? { src: icon, scale: 0.7, color: 'white' } : null,
          badges: { topRight: (item) => (item.weight > 50 ? { text: item.weight } : null) },
        }
      : {}),
  })
  return defineGraph({
    marks: [
      ...(zoneData.length > 0
        ? [live ? shapes(live, zoneOptions) : shapes(zoneData, zoneOptions)]
        : []),
      ...(pins.length > 0
        ? [shapes(pins, { node: 'node', fill: 'var(--graph-cat-5)', stroke: null, opacity: 0.4 })]
        : []),
      edges<Link | TimedLink>(links, {
        source: 'from',
        target: 'to',
        arrow: 'target',
        flow,
        ...(shrinking ? { widthScale: 'shrink' } : {}),
        ...(winding ? { waypoints: (link) => winding.get(link.id) } : {}),
        ...(timed || pairCount > 0 ? { time: spanOf } : {}),
        ...(pairCount > 0
          ? {
              merge: true,
              aggregateMembers: memberMode,
              aggregate: {
                label: (aggregate) => String(aggregate.count),
                width: (aggregate) => aggregate.count,
              },
            }
          : {}),
        ...(decor ? { dash: (link) => (link.strength > 0.6 ? 'dashed' : 'solid') } : {}),
        ...(looking
          ? {
              stroke: (link: Link) =>
                refreshed.has(link.id) ? 'var(--graph-accent)' : (null as never),
            }
          : {}),
        ...(split
          ? {
              ends: {
                split: (link) => link.strength,
                source: { stroke: 'var(--graph-cat-3)' },
                target: { stroke: 'var(--graph-cat-4)' },
              },
            }
          : {}),
        ...(merging
          ? {
              merge: { directed: false, min: 1, halves: merging === 'halves' },
              aggregate: {
                ends: {
                  source: {
                    stroke: (aggregate) =>
                      aggregate.backward.count > 0 ? 'var(--graph-cat-3)' : 'var(--graph-cat-4)',
                  },
                  target: { stroke: 'var(--graph-cat-4)' },
                },
              },
            }
          : {}),
      }),
      nodeMark,
      ...(clusters
        ? [
            edges(clusters.edges, {
              key: 'key',
              source: 'source',
              target: 'target',
              width: raw((edge) => Math.min(8, 1 + Math.log2(edge.count))),
              minZoom: (edge) => edge.minZoom,
              maxZoom: (edge) => edge.maxZoom,
            }),
            nodes(clusters.nodes, {
              key: 'key',
              x: 'x',
              y: 'y',
              units: 'screen',
              size: raw((group) => Math.min(56, 12 + 4.5 * Math.log2(group.count))),
              label: { text: (group) => String(group.count), placement: 'center' },
              minZoom: (group) => group.minZoom,
              maxZoom: (group) => group.maxZoom,
            }),
          ]
        : []),
      ...(stack > 0
        ? [
            groups(nodeData.slice(0, stack), {
              by: 'group',
              folded: false,
              container: { spread },
            }),
          ]
        : []),
    ],
    states: {
      muted: { opacity: 0.06, label: false },
      near: { others: { opacity: 0.06, label: false } },
      glow: {
        halo:
          halo === 'plain'
            ? true
            : { color: 'var(--graph-cat-2)', width: halo === 'wide' ? 12 : 6 },
      },
      flagged: stateBadges
        ? {
            badges: {
              topLeft: { text: '!', fill: 'var(--graph-cat-2)' },
              bottomRight: { image: { src: icon, color: 'white' } },
            },
          }
        : {},
    },
    hulls:
      hullCount > 0
        ? [
            hull({
              nodes: nodeMark,
              by: hullCell(nodeData, hullCount),
              ...(hullLabels ? { label: ({ value }) => String(value) } : {}),
            }),
          ]
        : [],
    layout: engine ? force({ engine, multilevel, untangle }) : null,
    ...(looking ? { looks: ['live', 'loading'] } : {}),
    interaction: { drag: elastic ? 'elastic' : true },
  })
}
const definition = define(items)

const { main } = createPage(messages.bench(formatNumber(items.length), formatNumber(links.length)))
const graph = mountGraph(main, {
  definition,
  ...(history
    ? { initialTime: { start: history.start, end: history.start + 90 * 86_400_000 } }
    : journal.length > 0
      ? { initialTime: { start: journalStart, end: journalStart } }
      : {}),
  ariaLabel: messages.graphLabel(formatNumber(items.length), formatNumber(links.length)),
})
const mounted = performance.now()
let countReports = 0
if (counting)
  graph.on('countchange', () => {
    countReports++
  })
const editor = live
  ? createShapeEditor(graph, {
      onEdit: (edits: readonly ShapeEdit[]) => {
        live.write(
          edits.flatMap((edit): SourceChange<Zone>[] => {
            const row = live.rows.get(String(edit.key))
            if (!row) return []
            if (edit.type === 'remove') return [{ type: 'delete', key: row.id, value: row }]
            if (edit.type !== 'change' || !edit.geometry) return []
            return [{ type: 'update', key: row.id, value: { ...row, geometry: edit.geometry } }]
          }),
        )
      },
    })
  : null
if (editor) mountShapeEditor(editor)
const layoutRuns: { readonly ms: number; readonly completed: boolean }[] = []
let layoutStarted = mounted
graph.on('layoutstart', () => {
  if (layoutRuns.length > 0) layoutStarted = performance.now()
})
graph.on('layoutend', ({ completed }) => {
  layoutRuns.push({ ms: performance.now() - layoutStarted, completed })
})
if (halo) graph.states.set('glow', { nodes: items.map((item) => item.id) })
await nextFrame()
await nextFrame()
const firstFrame = performance.now()
const timeline = history ? createTimeline(graph) : null
const timelineReady = performance.now()
if (timeline) {
  const view = mountTimeline(timeline, {
    ariaLabel: messages.timeLabel,
    labels: { ...messages.timeLabels, range: messages.timeRange },
  })
  view.element.classList.add('timeline')
  main.append(view.element)
}

Object.assign(window, {
  bench: {
    graph,
    items,
    links,
    zones,
    live,
    editor,
    frameCosts,
    countReports: () => countReports,
    refreshed,
    nextFrame,
    layoutRuns,
    history,
    pairStart: pairCount > 0 ? pairStart : null,
    timeline,
    define,
    journal,
    journalStart,
    attachJournal,
    renewHistory: () => {
      nodeHistory = journalHistory()
      return define(items)
    },
    timings: {
      timeline: timelineReady - firstFrame,
      generate: generated - started,
      clusters: grouped - generated,
      mount: mounted - grouped,
      firstFrame: firstFrame - mounted,
      shown: firstFrame,
    },
  },
})
