import { describe, expect, it } from 'vitest'
import type { Key } from '../types'
import {
  type ClusterNode,
  type ZoomClusterEdgeOptions,
  type ZoomClusters,
  zoomClusters,
} from './index'

interface Item {
  readonly id: Key
  readonly x?: number
  readonly y?: number
  readonly lon?: number
  readonly lat?: number
}

interface Link {
  readonly id: Key
  readonly from: Key
  readonly to: Key
}

function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

interface Case {
  readonly items: Item[]
  readonly links: Link[] | null
  readonly options: ZoomClusterEdgeOptions<Item, Link>
}

const spreads = [1, 3, 10, 30, 100, 300, 1000, 3000]

function sample(seed: number): Case {
  const next = random(seed * 7919 + 13)
  const geo = seed % 7 === 3
  const count = 1 + Math.floor(next() * (seed % 5 === 0 ? 900 : 320))
  const centers = 1 + Math.floor(next() * 6)
  const items: Item[] = []
  for (let index = 0; index < count; index++) {
    const roll = next()
    const id: Key = index % 4 === 0 ? index : `k${index}`
    if (roll < 0.03) {
      items.push({ id })
      continue
    }
    if (roll < 0.05 && items.length > 0) {
      items.push(items[Math.floor(next() * items.length)] as Item)
      continue
    }
    if (roll < 0.1 && items.length > 0) {
      const other = items[Math.floor(next() * items.length)] as Item
      items.push({ ...other, id })
      continue
    }
    const center = Math.floor(next() * centers)
    const spread = (spreads[Math.floor(next() * spreads.length)] as number) * (1 + next())
    if (geo) {
      items.push({
        id,
        lon: -170 + center * 55 + (next() - 0.5) * spread * 0.01,
        lat: -60 + (center % 3) * 50 + (next() - 0.5) * spread * 0.01,
      })
      continue
    }
    items.push({
      id,
      x: center * 1100 + (next() - 0.5) * spread,
      y: (center % 3) * 800 + (next() - 0.5) * spread,
    })
  }
  const withEdges = seed % 6 !== 1
  const links: Link[] = []
  if (withEdges) {
    const edges = Math.floor(count * next() * 3)
    for (let index = 0; index < edges; index++) {
      const a = items[Math.floor(next() * items.length)] as Item
      const near = items[Math.min(items.length - 1, items.indexOf(a) + 1 + Math.floor(next() * 4))]
      const b =
        next() < 0.02
          ? { id: 'missing' }
          : next() < 0.6 && near
            ? near
            : (items[Math.floor(next() * items.length)] as Item)
      links.push({
        id: next() < 0.02 && index > 0 ? `e${index - 1}` : `e${index}`,
        from: a.id,
        to: b.id,
      })
    }
  }
  const options: ZoomClusterEdgeOptions<Item, Link> = {
    source: 'from',
    target: 'to',
    ...(geo ? { longitude: 'lon', latitude: 'lat' } : {}),
    ...(seed % 4 === 2 ? { radius: 20 + next() * 120 } : {}),
    ...(seed % 9 === 4 ? { crossFade: false } : {}),
    ...(seed % 5 === 3 ? { directed: true } : {}),
    ...(seed % 11 === 5 ? { minZoom: 2 ** -6 } : {}),
    ...(seed % 13 === 6 ? { maxZoom: 3 } : {}),
  }
  return { items, links: withEdges ? links : null, options }
}

function rounded(_key: string, value: unknown): unknown {
  return typeof value === 'number' && !Number.isInteger(value)
    ? Number(value.toPrecision(12))
    : value
}

function serialize(result: ZoomClusters, items: readonly Item[], geo: boolean): string {
  const groups = result.nodes.map((group: ClusterNode) => [
    Object.keys(group),
    group.key,
    group.count,
    group.members,
    group.x,
    group.y,
    group.longitude,
    group.latitude,
    group.minZoom,
    group.maxZoom,
  ])
  const edges = result.edges.map((edge) => [
    Object.keys(edge),
    edge.key,
    edge.source,
    edge.target,
    edge.count,
    edge.members,
    edge.minZoom,
    edge.maxZoom,
  ])
  const levels = items.map((item) => result.minZoomOf(item.id))
  levels.push(result.minZoomOf('missing'))
  return JSON.stringify(
    [groups, edges, result.levels, result.maxZoom, levels],
    geo ? rounded : undefined,
  )
}

function fingerprint(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return `${(b >>> 0).toString(16).padStart(8, '0')}${(a >>> 0).toString(16).padStart(8, '0')}:${text.length}`
}

function run(seed: number): string {
  const { items, links, options } = sample(seed)
  const result = links ? zoomClusters(items, links, options) : zoomClusters(items, options)
  return fingerprint(serialize(result, items, options.longitude !== undefined))
}

const prints: readonly string[] = [
  '93b21e1696e242d0:324814',
  'd8037793afd3bc24:15566',
  '3fe25e0c6841e209:62285',
  'e475397d3febc7e8:98487',
  'b85eef48adaffa18:112720',
  'd3f0813b3fe41049:482587',
  '1f086f4261c2d0a8:112304',
  '421fb90558868262:35469',
  'ddf298014774c6c7:414570',
  '87215a5fbad0367a:347935',
  '5d24143d1139c6d9:854408',
  '419ebb6dae2eddfe:27',
  'cfd48b7240e3f19c:5451',
  'aa375c817f330279:5122',
  '1f79f7dc6266d828:14845',
  '03b149be42eaad46:384501',
  'cfc4a45123e46a99:95247',
  '5b9125acf4f447a5:125726',
  '02f4c6ad447faee8:60985',
  '5c6d5c7e5d85df81:17065',
  'd2fdf95c5b611d8b:531337',
  'f3f1663d1769ae41:235030',
  '9699c8e07707fc6e:95650',
  'ccec82128c5a40de:78334',
  '55d5d556e53b0a6b:290024',
  '718ea5c28cd212f2:145890',
  '3a4c17ef8cc45b21:4825',
  'ef735fceef048019:12118',
  'e423580c6c4d46c6:49111',
  'e0b6914835cf54d2:16670',
  '3ef0dcccf957fa95:417498',
  'c79a57d174e1b54a:15906',
  'ae0879a141194ee9:87402',
  'bccde1cc77c9f11d:58044',
  '9a653fba5a6dbae4:129937',
  '20db91cfa1503f6e:336665',
  'ab86dac8958f7d45:344398',
  '22ce6d83aa56094e:37238',
  '190e73d63f32379e:325927',
  'bb3aae00b1ae4cb7:392952',
  'a98ed284a88c277d:174',
  'f4eea285c95de907:12896',
  'b1e941b8745de90d:42012',
  '1d12ff23bdb3b4c6:9760',
  '0c54f83c4effd688:97248',
  'be370008fd739bef:22783',
  '9739736e6e8f34ab:200660',
  '24fcbde0b3d68af5:170942',
  '46450d12e86d289b:166695',
  'dfcce5f455aa1024:23230',
  '22d121f12558c2d5:604763',
  '597443bfeb6951a0:314677',
  'aae2b443a03ad4a4:59891',
  '63aa27fddc77fe92:314167',
  '34b569a08623d12b:143428',
  '02829af03a847163:5118',
  '53476c5b6c8e39f4:20945',
  '266bc8693be6dc08:41682',
  '956086d7caf76bb8:52654',
  '5163fd839ea6477a:69481',
]

describe('zoomClusters output', () => {
  it('stays the same, byte for byte, as before the follower', () => {
    const seen = Array.from({ length: 60 }, (_, seed) => run(seed))
    expect(seen).toEqual(prints)
  })
})
