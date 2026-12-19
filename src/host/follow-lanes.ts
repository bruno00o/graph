import { isKey } from '../core/accessor'
import { wrapShift } from '../core/edge-waypoints'
import type { EdgeRecord } from '../core/graph-model'
import type { Key } from '../types'

const walkLimit = 64
const stride = 4
const firstLimit = 8
const turn = Math.PI * 2

export interface LaneLine {
  readonly key: Key
  readonly carriers: readonly Key[]
  readonly dirs: Int8Array
  readonly steps: Int32Array
  readonly angles: Float64Array
  readonly packs: (Pack | undefined)[]
  readonly gap: number
  readonly rank: number
  readonly arrival: number
  sense: number
  readonly places: Float64Array
}

interface Entry {
  readonly line: LaneLine
  readonly at: number
  readonly key: number
  lead: number
}

interface Around {
  readonly carriers: Key[]
  readonly pairs: number[][]
}

interface Pack {
  readonly entries: Entry[]
  readonly arriving: Entry[]
  width: number
  from: number
  to: number
  resort: boolean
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

function next(steps: Int32Array, at: number, node: number): number {
  const base = at * stride
  if (at < 0 || base >= steps.length || steps[base + 3] === 0) return -1
  if (steps[base] !== node && steps[base + 1] !== node) return -1
  return steps[base + 2] as number
}

function angleAt(line: LaneLine, at: number, node: number): number {
  return line.angles[at * 2 + (line.steps[at * stride] === node ? 0 : 1)] as number
}

function relative(from: number, to: number): number {
  const value = to - from
  return value <= 0 ? value + turn : value
}

function pairAngle(pairs: number[], node: number): number | undefined {
  for (let k = 0; k < pairs.length; k += 2) if (pairs[k] === node) return pairs[k + 1]
  return undefined
}

export class LanePacks {
  readonly #source: LaneSource
  readonly #packs = new Map<Key, Pack>()
  readonly #lines = new Map<Key, LaneLine>()
  readonly #angles = new Map<Key, number[]>()
  readonly #around = new Map<number, Around>()
  readonly #touched = new Set<Key>()
  readonly placed: Set<Key> = new Set()
  readonly widened: Set<Key> = new Set()
  #spread: Float64Array = new Float64Array(16)
  #aiming: LaneLine[] = []
  #aimAt = 0
  readonly #forgotten = new Set<Key>()
  #wideCount = 0
  stale: boolean = false

  constructor(source: LaneSource) {
    this.#source = source
  }

  get size(): number {
    return this.#packs.size
  }

  get busy(): boolean {
    return this.#touched.size > 0 || this.#aimAt < this.#aiming.length
  }

  get aiming(): boolean {
    return this.#aimAt < this.#aiming.length
  }

  width(carrier: Key): number {
    return this.#packs.get(carrier)?.width ?? 0
  }

  line(key: Key): LaneLine | undefined {
    return this.#lines.get(key)
  }

  get anyWide(): boolean {
    return this.#wideCount > 0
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
    this.#around.clear()
    this.#touched.clear()
    this.#aiming = []
    this.#aimAt = 0
    this.#forgotten.clear()
    this.#wideCount = 0
  }

  remove(key: Key): void {
    const line = this.#lines.get(key)
    if (!line) return
    this.#lines.delete(key)
    this.placed.add(key)
    const { dirs, carriers } = line
    for (let at = 0; at < dirs.length; at++) {
      if (dirs[at] === 0) continue
      const carrier = carriers[at] as Key
      const pack = this.#packs.get(carrier)
      if (!pack) continue
      if (drop(pack.entries, line, at) || drop(pack.arriving, line, at)) this.#touched.add(carrier)
    }
  }

  insert(
    key: Key,
    carriers: readonly Key[],
    gap: number,
    rank: number,
    arrival: number,
    start: number,
  ): void {
    const length = carriers.length
    const steps = new Int32Array(length * stride).fill(-1)
    const dirs = this.#walk(carriers, start, steps)
    const line: LaneLine = {
      key,
      carriers,
      dirs,
      steps,
      angles: new Float64Array(length * 2).fill(-1),
      packs: new Array<Pack | undefined>(length),
      gap,
      rank,
      arrival,
      sense: 0,
      places: new Float64Array(length),
    }
    this.#lines.set(key, line)
    this.placed.add(key)
    this.#aim(line)
    const packs = line.packs
    for (let at = 0; at < length; at++) {
      const dir = dirs[at] as number
      if (dir === 0) {
        if (steps[at * stride + 2] !== -1) packs[at] = this.#packs.get(carriers[at] as Key)
        continue
      }
      const carrier = carriers[at] as Key
      let pack = this.#packs.get(carrier)
      if (!pack) {
        pack = { entries: [], arriving: [], width: 0, from: -1, to: -1, resort: false }
        this.#packs.set(carrier, pack)
      }
      packs[at] = pack
      const base = at * stride
      pack.from = steps[base + (dir > 0 ? 0 : 1)] as number
      pack.to = steps[base + (dir > 0 ? 1 : 0)] as number
      if (pack.arriving.length === 0) this.#touched.add(carrier)
      pack.arriving.push({ line, at, key: rank * dir, lead: 0 })
    }
  }

  sameWalk(line: LaneLine, start: number): boolean {
    const dirs = this.#walk(line.carriers, start, null)
    for (let at = 0; at < dirs.length; at++) if (dirs[at] !== line.dirs[at]) return false
    return true
  }

  forgetAngles(carrier: Key): void {
    if (this.aiming) this.#forgotten.add(carrier)
    const pairs = this.#angles.get(carrier)
    if (!pairs) return
    this.#angles.delete(carrier)
    for (let k = 0; k < pairs.length; k += 2) this.#unlist(pairs[k] as number, carrier)
  }

  #unlist(node: number, carrier: Key): void {
    const around = this.#around.get(node)
    if (!around) return
    const at = around.carriers.indexOf(carrier)
    if (at >= 0) {
      around.carriers.splice(at, 1)
      around.pairs.splice(at, 1)
    }
    if (around.carriers.length === 0) this.#around.delete(node)
  }

  settle(deadline: number = Number.POSITIVE_INFINITY): boolean {
    let first = true
    const aiming = this.#aiming
    while (this.#aimAt < aiming.length) {
      if (!first && performance.now() >= deadline) return false
      first = false
      const line = aiming[this.#aimAt++] as LaneLine
      if (this.#lines.get(line.key) === line) this.#aim(line)
    }
    if (aiming.length > 0) {
      this.#aiming = []
      this.#aimAt = 0
      for (const carrier of this.#forgotten) this.forgetAngles(carrier)
      this.#forgotten.clear()
    }
    for (const carrier of this.#touched) {
      if (!first && performance.now() >= deadline) return false
      first = false
      this.#touched.delete(carrier)
      const pack = this.#packs.get(carrier)
      if (pack?.resort) {
        pack.resort = false
        const { entries, arriving } = pack
        for (const entry of arriving) entries.push(entry)
        arriving.length = 0
        this.#lead(pack, entries)
        entries.sort((a, b) => this.#order(pack, a, b))
      } else if (pack && pack.arriving.length > 0) {
        this.#admit(pack)
      }
      this.#repack(carrier)
    }
    return true
  }

  #admit(pack: Pack): void {
    const { entries, arriving } = pack
    this.#lead(pack, entries)
    this.#lead(pack, arriving)
    if (arriving.length * 8 >= entries.length) {
      for (const entry of arriving) entries.push(entry)
      entries.sort((a, b) => this.#order(pack, a, b))
    } else {
      for (const entry of arriving) {
        let low = 0
        let high = entries.length
        while (low < high) {
          const middle = (low + high) >> 1
          if (this.#order(pack, entry, entries[middle] as Entry) > 0) low = middle + 1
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
    for (const [node, around] of this.#around) {
      const { carriers, pairs: lists } = around
      fresh.length = 0
      let moved = false
      for (let index = 0; index < carriers.length; index++) {
        const next = this.#angle(node, carriers[index] as Key)
        fresh.push(next)
        if (next !== pairAngle(lists[index] as number[], node)) moved = true
      }
      if (!moved) continue
      const before = this.#cyclic(node, carriers)
      let lost = false
      let kept = 0
      for (let index = 0; index < carriers.length; index++) {
        const carrier = carriers[index] as Key
        const pairs = lists[index] as number[]
        const value = fresh[index] ?? null
        for (let k = 0; k < pairs.length; k += 2) {
          if (pairs[k] !== node) continue
          if (value === null) pairs.splice(k, 2)
          else pairs[k + 1] = value
          break
        }
        if (value === null) {
          lost = true
          if (pairs.length === 0) this.#angles.delete(carrier)
        } else {
          lists[kept] = pairs
          carriers[kept++] = carrier
        }
      }
      carriers.length = kept
      lists.length = kept
      if (kept === 0) {
        this.#around.delete(node)
        continue
      }
      const cyclic = lost || this.#cyclic(node, carriers) !== before
      for (const carrier of carriers) {
        const pack = this.#packs.get(carrier)
        if (!pack) continue
        for (const list of [pack.entries, pack.arriving]) {
          for (const { line } of list) {
            aimed.add(line)
            if (!cyclic) continue
            const { dirs } = line
            for (let at = 0; at < dirs.length; at++) {
              if (dirs[at] !== 0) resort.add(line.carriers[at] as Key)
            }
          }
        }
      }
    }
    this.#aiming = [...aimed]
    this.#aimAt = 0
    for (const carrier of resort) {
      const pack = this.#packs.get(carrier)
      if (!pack || pack.entries.length + pack.arriving.length < 2) continue
      pack.resort = true
      this.#touched.add(carrier)
    }
  }

  #cyclic(node: number, carriers: readonly Key[]): string {
    const angleOf = (key: Key): number => pairAngle(this.#angles.get(key) ?? [], node) ?? 0
    const keys = [...carriers].sort((a, b) => {
      const da = angleOf(a)
      const db = angleOf(b)
      return da === db ? keyOrder(a, b) : da - db
    })
    let text = ''
    let previous = Number.NaN
    for (const key of keys) {
      const angle = angleOf(key)
      text += `${angle === previous ? '=' : '<'}${spell(key)}`
      previous = angle
    }
    return text
  }

  #repack(carrier: Key): void {
    const pack = this.#packs.get(carrier)
    if (!pack) return
    const entries = pack.entries
    const count = entries.length
    if (count === 0) {
      if (pack.width > 0) {
        this.widened.add(carrier)
        this.#wideCount--
      }
      this.#packs.delete(carrier)
      return
    }
    if (this.#spread.length < count) {
      this.#spread = new Float64Array(Math.max(count, this.#spread.length * 2))
    }
    const positions = this.#spread
    let position = 0
    for (let index = 0; index < count; index++) {
      const entry = entries[index] as Entry
      if (index > 0) position += ((entries[index - 1] as Entry).line.gap + entry.line.gap) / 2
      positions[index] = position
    }
    const middle = position / 2
    for (let index = 0; index < count; index++) {
      const { line, at } = entries[index] as Entry
      const place = (positions[index] as number) - middle
      if (line.places[at] !== place) {
        line.places[at] = place
        this.placed.add(line.key)
      }
    }
    const width = (positions[count - 1] as number) - (positions[0] as number)
    if (width !== pack.width) {
      if (pack.width > 0) this.#wideCount--
      if (width > 0) this.#wideCount++
      pack.width = width
      this.widened.add(carrier)
    }
  }

  #walk(carriers: readonly Key[], start: number, steps: Int32Array | null): Int8Array {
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
        const x = source.x(end)
        const y = source.y(end)
        const toSource = (this.#near(x, source.x(from)) - x) ** 2 + (source.y(from) - y) ** 2
        const toTarget = (this.#near(x, source.x(to)) - x) ** 2 + (source.y(to) - y) ** 2
        reverse = toTarget < toSource
      }
      end = reverse ? from : to
      const repeated = seen.has(carrier)
      if (steps) {
        const base = at * stride
        steps[base] = reverse ? to : from
        steps[base + 1] = end
        steps[base + 2] = record.index
        steps[base + 3] = repeated ? 0 : reverse ? -1 : 1
      }
      if (repeated) continue
      seen.add(carrier)
      dirs[at] = reverse ? -1 : 1
    }
    return dirs
  }

  #near(x: number, other: number): number {
    return this.#source.wrap() ? other - wrapShift(x, other) : other
  }

  #lead(pack: Pack, entries: readonly Entry[]): void {
    const node = pack.to
    for (const entry of entries) {
      if (node < 0) {
        entry.lead = 0
        continue
      }
      const line = entry.line
      const steps = line.steps
      const along = entry.at + (steps[entry.at * stride + 3] as number)
      entry.lead =
        next(steps, along, node) < 0
          ? -1
          : relative(angleAt(line, entry.at, node), angleAt(line, along, node))
    }
  }

  #order(pack: Pack, a: Entry, b: Entry): number {
    if (a.key !== b.key) return a.key > b.key ? 1 : -1
    if (a.lead !== b.lead) return a.lead > b.lead ? 1 : -1
    return this.#compare(pack, a, b)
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
    const la = a.line
    const lb = b.line
    const sa = la.steps
    const sb = lb.steps
    const stepA = (sa[a.at * stride + 3] as number) * sense
    const stepB = (sb[b.at * stride + 3] as number) * sense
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
        const entry = sa[na * stride] as number
        node = entry === node ? (sa[na * stride + 1] as number) : entry
        if (node < 0) return 0
        qa = na
        qb = nb
        continue
      }
      const from = angleAt(la, qa, node)
      const ra = xa < 0 ? -1 : relative(from, angleAt(la, na, node))
      const rb = xb < 0 ? -1 : relative(from, angleAt(lb, nb, node))
      if (ra === rb) {
        const order =
          xa < 0 || xb < 0 ? 0 : keyOrder(la.carriers[na] as Key, lb.carriers[nb] as Key)
        return order * sense
      }
      return (ra > rb ? 1 : -1) * sense
    }
    return 0
  }

  #aim(line: LaneLine): void {
    const { carriers, steps, angles } = line
    for (let at = 0; at < carriers.length; at++) {
      const carrier = carriers[at]
      if (!isKey(carrier)) continue
      const entry = steps[at * stride] as number
      const exit = steps[at * stride + 1] as number
      if (entry < 0 && exit < 0) {
        angles[at * 2] = 0
        angles[at * 2 + 1] = 0
        continue
      }
      let pairs = this.#angles.get(carrier)
      if (!pairs) {
        pairs = []
        this.#angles.set(carrier, pairs)
      }
      angles[at * 2] = entry < 0 ? 0 : this.#cached(pairs, entry, carrier)
      angles[at * 2 + 1] = exit < 0 ? 0 : this.#cached(pairs, exit, carrier)
    }
  }

  #cached(pairs: number[], node: number, carrier: Key): number {
    const known = pairAngle(pairs, node)
    if (known !== undefined) return known
    const angle = this.#angle(node, carrier) ?? 0
    pairs.push(node, angle)
    const around = this.#around.get(node)
    if (around) {
      around.carriers.push(carrier)
      around.pairs.push(pairs)
    } else {
      this.#around.set(node, { carriers: [carrier], pairs: [pairs] })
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

function drop(list: Entry[], line: LaneLine, at: number): boolean {
  for (let index = 0; index < list.length; index++) {
    const entry = list[index] as Entry
    if (entry.line !== line || entry.at !== at) continue
    list.splice(index, 1)
    return true
  }
  return false
}
