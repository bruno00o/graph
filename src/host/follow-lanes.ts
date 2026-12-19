import { isKey } from '../core/accessor'
import { wrapShift } from '../core/edge-waypoints'
import type { EdgeRecord } from '../core/graph-model'
import type { Key } from '../types'

const walkLimit = 64
const stride = 6
const firstLimit = 8
const turn = Math.PI * 2

export interface LaneLine {
  readonly key: Key
  readonly carriers: readonly Key[]
  readonly dirs: Int8Array
  readonly steps: Float64Array
  readonly gap: number
  readonly rank: number
  readonly arrival: number
  sense: number
  readonly places: Float64Array
}

interface Entry {
  readonly line: LaneLine
  readonly at: number
  readonly steps: Float64Array
  readonly key: number
}

interface Pack {
  readonly entries: Entry[]
  readonly arriving: Entry[]
  width: number
  from: number
  to: number
}

export interface LaneSource {
  edge(key: Key): EdgeRecord | undefined
  list(key: Key): readonly Key[] | undefined
  x(node: number): number
  y(node: number): number
  waypoints(index: number): { readonly first: number; readonly count: number } | null
  point(at: number, axis: 0 | 1): number
  wrap(): boolean
}

function spell(key: Key): string {
  return typeof key === 'number'
    ? `n${key};`
    : typeof key === 'string'
      ? `s${key.length}:${key}`
      : 'x;'
}

function canonicalReversed(keys: readonly Key[]): boolean {
  let forward = ''
  let backward = ''
  for (let k = 0; k < keys.length; k++) {
    forward += spell(keys[k] as Key)
    backward += spell(keys[keys.length - 1 - k] as Key)
  }
  return backward < forward
}

function keyOrder(a: Key, b: Key): number {
  if (a === b) return 0
  const ta = typeof a
  const tb = typeof b
  if (ta !== tb) return ta < tb ? -1 : 1
  return a < b ? -1 : 1
}

function next(steps: Float64Array, at: number, node: number): number {
  const base = at * stride
  if (at < 0 || base >= steps.length || steps[base + 5] === 0) return -1
  if (steps[base] !== node && steps[base + 1] !== node) return -1
  return steps[base + 4] ?? -1
}

function angleAt(steps: Float64Array, at: number, node: number): number {
  const base = at * stride
  return steps[base + (steps[base] === node ? 2 : 3)] ?? 0
}

function relative(from: number, to: number): number {
  const value = to - from
  return value <= 0 ? value + turn : value
}

export class LanePacks {
  readonly #source: LaneSource
  readonly #packs = new Map<Key, Pack>()
  readonly #lines = new Map<Key, LaneLine>()
  readonly #angles = new Map<number, Map<Key, number>>()
  readonly #touched = new Set<Key>()
  readonly placed: Set<Key> = new Set()
  readonly widened: Set<Key> = new Set()
  stale: boolean = false

  constructor(source: LaneSource) {
    this.#source = source
  }

  get size(): number {
    return this.#packs.size
  }

  width(carrier: Key): number {
    return this.#packs.get(carrier)?.width ?? 0
  }

  line(key: Key): LaneLine | undefined {
    return this.#lines.get(key)
  }

  *wide(): Generator<Key> {
    for (const [carrier, pack] of this.#packs) if (pack.width > 0) yield carrier
  }

  clear(): void {
    for (const line of this.#lines.values()) this.placed.add(line.key)
    for (const [carrier, pack] of this.#packs) if (pack.width > 0) this.widened.add(carrier)
    this.#packs.clear()
    this.#lines.clear()
    this.#angles.clear()
  }

  remove(key: Key): void {
    const line = this.#lines.get(key)
    if (!line) return
    this.#lines.delete(key)
    this.placed.add(key)
    line.dirs.forEach((dir, at) => {
      if (dir === 0) return
      const carrier = line.carriers[at] as Key
      const pack = this.#packs.get(carrier)
      if (!pack) return
      const index = pack.entries.findIndex((entry) => entry.line === line && entry.at === at)
      if (index < 0) return
      pack.entries.splice(index, 1)
      this.#touched.add(carrier)
    })
  }

  insert(
    key: Key,
    carriers: readonly Key[],
    gap: number,
    rank: number,
    arrival: number,
    start: number,
  ): void {
    const steps = new Float64Array(carriers.length * stride).fill(-1)
    const dirs = this.#walk(carriers, start, steps)
    const line: LaneLine = {
      key,
      carriers,
      dirs,
      steps,
      gap,
      rank,
      arrival,
      sense: 0,
      places: new Float64Array(carriers.length),
    }
    this.#lines.set(key, line)
    this.placed.add(key)
    this.#aim(line)
    dirs.forEach((dir, at) => {
      if (dir === 0) return
      const carrier = carriers[at] as Key
      let pack = this.#packs.get(carrier)
      if (!pack) {
        pack = { entries: [], arriving: [], width: 0, from: -1, to: -1 }
        this.#packs.set(carrier, pack)
      }
      const forward = dir > 0
      pack.from = steps[at * stride + (forward ? 0 : 1)] ?? -1
      pack.to = steps[at * stride + (forward ? 1 : 0)] ?? -1
      pack.arriving.push({ line, at, steps, key: rank * dir })
      this.#touched.add(carrier)
    })
  }

  sameWalk(line: LaneLine, start: number): boolean {
    const dirs = this.#walk(line.carriers, start, null)
    for (let at = 0; at < dirs.length; at++) if (dirs[at] !== line.dirs[at]) return false
    return true
  }

  forgetAngles(carrier: Key): void {
    for (const table of this.#angles.values()) table.delete(carrier)
  }

  settle(): void {
    for (const carrier of this.#touched) {
      const pack = this.#packs.get(carrier)
      if (pack && pack.arriving.length > 0) this.#admit(pack)
      this.#repack(carrier)
    }
    this.#touched.clear()
  }

  #admit(pack: Pack): void {
    const { entries, arriving } = pack
    if (arriving.length * 8 >= entries.length) {
      for (const entry of arriving) entries.push(entry)
      entries.sort((a, b) => this.#compare(pack, a, b))
    } else {
      for (const entry of arriving) {
        let low = 0
        let high = entries.length
        while (low < high) {
          const middle = (low + high) >> 1
          if (this.#compare(pack, entry, entries[middle] as Entry) > 0) low = middle + 1
          else high = middle
        }
        entries.splice(low, 0, entry)
      }
    }
    arriving.length = 0
  }

  reorder(): void {
    this.stale = false
    const resort = new Set<Key>()
    const aimed = new Set<LaneLine>()
    const fresh: (number | null)[] = []
    for (const [node, table] of this.#angles) {
      fresh.length = 0
      let moved = false
      for (const [carrier, angle] of table) {
        const next = this.#angle(node, carrier)
        fresh.push(next)
        if (next !== angle) moved = true
      }
      if (!moved) continue
      const before = this.#cyclic(table)
      let index = 0
      let lost = false
      for (const carrier of [...table.keys()]) {
        const next = fresh[index++] ?? null
        if (next === null) {
          table.delete(carrier)
          lost = true
        } else {
          table.set(carrier, next)
        }
      }
      if (table.size === 0) {
        this.#angles.delete(node)
        continue
      }
      const cyclic = lost || this.#cyclic(table) !== before
      for (const carrier of table.keys()) {
        const pack = this.#packs.get(carrier)
        if (!pack) continue
        for (const { line } of pack.entries) {
          aimed.add(line)
          if (!cyclic) continue
          line.dirs.forEach((dir, at) => {
            if (dir !== 0) resort.add(line.carriers[at] as Key)
          })
        }
      }
    }
    for (const line of aimed) this.#aim(line)
    for (const carrier of resort) {
      const pack = this.#packs.get(carrier)
      if (!pack || pack.entries.length < 2) continue
      const sorted = [...pack.entries].sort((a, b) => this.#compare(pack, a, b))
      let same = true
      for (let k = 0; k < sorted.length; k++) {
        if (sorted[k] !== pack.entries[k]) {
          same = false
          break
        }
      }
      if (same) continue
      pack.entries.splice(0, pack.entries.length, ...sorted)
      this.#touched.add(carrier)
    }
    this.settle()
  }

  #cyclic(table: Map<Key, number>): string {
    const keys = [...table.keys()].sort((a, b) => {
      const da = table.get(a) ?? 0
      const db = table.get(b) ?? 0
      return da === db ? keyOrder(a, b) : da - db
    })
    let text = ''
    let previous = Number.NaN
    for (const key of keys) {
      const angle = table.get(key) ?? 0
      text += `${angle === previous ? '=' : '<'}${spell(key)}`
      previous = angle
    }
    return text
  }

  #repack(carrier: Key): void {
    const pack = this.#packs.get(carrier)
    if (!pack) return
    const entries = pack.entries
    if (entries.length === 0) {
      if (pack.width > 0) this.widened.add(carrier)
      this.#packs.delete(carrier)
      return
    }
    let position = 0
    const positions: number[] = []
    for (let index = 0; index < entries.length; index++) {
      const entry = entries[index] as Entry
      if (index > 0) position += ((entries[index - 1] as Entry).line.gap + entry.line.gap) / 2
      positions.push(position)
    }
    const middle = position / 2
    for (let index = 0; index < entries.length; index++) {
      const { line, at } = entries[index] as Entry
      const place = (positions[index] as number) - middle
      if (line.places[at] !== place) {
        line.places[at] = place
        this.placed.add(line.key)
      }
    }
    const width = (positions[entries.length - 1] as number) - (positions[0] as number)
    if (width !== pack.width) {
      pack.width = width
      this.widened.add(carrier)
    }
  }

  #walk(carriers: readonly Key[], start: number, steps: Float64Array | null): Int8Array {
    const source = this.#source
    const dirs = new Int8Array(carriers.length)
    const seen = new Set<Key>()
    let end = start
    for (let at = 0; at < carriers.length; at++) {
      const carrier = carriers[at]
      if (!isKey(carrier)) continue
      const record = source.edge(carrier)
      if (!record) continue
      const from = record.sourceIndex
      const to = record.targetIndex
      let reverse = to === end && from !== end
      if (from !== end && to !== end) {
        const x = this.#endX(end)
        const y = source.y(end)
        const toSource = (this.#near(x, source.x(from)) - x) ** 2 + (source.y(from) - y) ** 2
        const toTarget = (this.#near(x, source.x(to)) - x) ** 2 + (source.y(to) - y) ** 2
        reverse = toTarget < toSource
      }
      end = reverse ? from : to
      if (steps) {
        steps[at * stride] = reverse ? to : from
        steps[at * stride + 1] = end
        steps[at * stride + 4] = record.index
        steps[at * stride + 5] = seen.has(carrier) ? 0 : reverse ? -1 : 1
      }
      if (seen.has(carrier)) continue
      seen.add(carrier)
      dirs[at] = reverse ? -1 : 1
    }
    return dirs
  }

  #endX(node: number): number {
    return this.#source.x(node)
  }

  #near(x: number, other: number): number {
    return this.#source.wrap() ? other - wrapShift(x, other) : other
  }

  #compare(pack: Pack, a: Entry, b: Entry): number {
    if (a.key !== b.key) return a.key > b.key ? 1 : -1
    const forward = this.#fork(pack, a, b, 1)
    if (forward !== 0) return forward
    const backward = this.#fork(pack, a, b, -1)
    if (backward !== 0) return backward
    const la = a.line
    const lb = b.line
    if (la.arrival === lb.arrival) return 0
    if (la.sense === 0) la.sense = canonicalReversed(la.carriers) ? -1 : 1
    const sense = la.carriers.length < 2 ? 1 : (la.dirs[a.at] ?? 0) * la.sense
    return (la.arrival > lb.arrival ? 1 : -1) * sense
  }

  #fork(pack: Pack, a: Entry, b: Entry, sense: number): number {
    const sa = a.steps
    const sb = b.steps
    const stepA = (sa[a.at * stride + 5] ?? 0) * sense
    const stepB = (sb[b.at * stride + 5] ?? 0) * sense
    let node = sense > 0 ? pack.to : pack.from
    if (node < 0) return 0
    let qa = a.at
    let qb = b.at
    for (let step = 0; step < walkLimit; step++) {
      const na = qa + stepA
      const nb = qb + stepB
      const xa = next(sa, na, node)
      const xb = next(sb, nb, node)
      if (xa < 0 && xb < 0) return 0
      if (xa >= 0 && xa === xb) {
        const entry = sa[na * stride] ?? -1
        node = entry === node ? (sa[na * stride + 1] ?? -1) : entry
        if (node < 0) return 0
        qa = na
        qb = nb
        continue
      }
      const from = angleAt(sa, qa, node)
      const ra = xa < 0 ? -1 : relative(from, angleAt(sa, na, node))
      const rb = xb < 0 ? -1 : relative(from, angleAt(sb, nb, node))
      if (ra === rb) {
        const order =
          xa < 0 || xb < 0 ? 0 : keyOrder(a.line.carriers[na] as Key, b.line.carriers[nb] as Key)
        return order * sense
      }
      return (ra > rb ? 1 : -1) * sense
    }
    return 0
  }

  #aim(line: LaneLine): void {
    const { carriers, steps } = line
    for (let at = 0; at < carriers.length; at++) {
      const carrier = carriers[at]
      if (!isKey(carrier)) continue
      const base = at * stride
      const entry = steps[base] ?? -1
      const exit = steps[base + 1] ?? -1
      steps[base + 2] = entry < 0 ? 0 : this.#tableAngle(entry, carrier)
      steps[base + 3] = exit < 0 ? 0 : this.#tableAngle(exit, carrier)
    }
  }

  #tableAngle(node: number, carrier: Key): number {
    let table = this.#angles.get(node)
    if (!table) {
      table = new Map()
      this.#angles.set(node, table)
    }
    let angle = table.get(carrier)
    if (angle === undefined) {
      angle = this.#angle(node, carrier) ?? 0
      table.set(carrier, angle)
    }
    return angle
  }

  #angle(node: number, carrier: Key): number | null {
    const source = this.#source
    const record = source.edge(carrier)
    if (!record || (record.sourceIndex !== node && record.targetIndex !== node)) return null
    const x = source.x(node)
    const y = source.y(node)
    const point = this.#first(carrier, node, 0)
    if (!point) return 0
    const angle = Math.atan2(point[1] - y, this.#near(x, point[0]) - x)
    return Number.isFinite(angle) ? angle : 0
  }

  #first(carrier: Key, node: number, depth: number): [number, number] | null {
    const source = this.#source
    const record = source.edge(carrier)
    if (!record) return null
    const atSource = record.sourceIndex === node
    const other = atSource ? record.targetIndex : record.sourceIndex
    const list = source.list(carrier)
    if (list && list.length > 0 && depth < firstLimit) {
      const next = list[atSource ? 0 : list.length - 1]
      const carried = isKey(next) ? source.edge(next) : undefined
      if (carried && (carried.sourceIndex === node || carried.targetIndex === node)) {
        const deeper = this.#first(next as Key, node, depth + 1)
        if (deeper) return deeper
      }
    } else if (!list) {
      const stored = source.waypoints(record.index)
      if (stored && stored.count > 0) {
        const at = atSource ? stored.first : stored.first + stored.count - 1
        return [source.point(at, 0), source.point(at, 1)]
      }
    }
    return [source.x(other), source.y(other)]
  }
}
