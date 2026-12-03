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
    const spread = 10 ** (next() * 3.5)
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

function serialize(result: ZoomClusters, items: readonly Item[]): string {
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
  return JSON.stringify([groups, edges, result.levels, result.maxZoom, levels])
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
  return fingerprint(serialize(result, items))
}

const prints: readonly string[] = [
  '78628b657fa6a986:156878',
  '5e508407332f3a94:14741',
  '9ab87277a918abf0:118818',
  'a1614141124408de:240198',
  '2d2e221916283a61:69730',
  '0f05b988b1d4170f:726171',
  '3d75abcfded4ad94:33569',
  'c4172179987cda09:34214',
  '179fee5999f863a6:444059',
  '011b1d53aae59eb7:275895',
  'ba6d6b2c6c60e968:300907',
  '419ebb6dae2eddfe:27',
  '0292a886f709401e:7300',
  '12fe84fc990ab8e1:4242',
  'fc15b5a53c44eed1:59960',
  '47364a5b8bb54706:146131',
  '37806a4e4fff3f88:76540',
  '90cb1f2fa3191509:40775',
  'c8a8ca24069bea3e:72439',
  'f70f3b8b511d982b:15853',
  '6971de7e19eb613f:812481',
  '0df3db84eb49e12b:264501',
  'a7fac75c23232e57:151786',
  '8961fd662ff8e65c:279327',
  'e7d5af0052a50b0a:291875',
  '78826c8b069ecda8:140598',
  '1ceceec219930766:3764',
  '911b56553c51167b:22256',
  '073a79bc10dd2406:48474',
  '98cbb65f0f2cd951:67077',
  'cdbc5f011c83a0fd:392615',
  '73c988eef456528e:19025',
  'c0df57d3e1ad4314:74968',
  'a79a0a8a6a4240e2:205068',
  'b6af3103102b5ee3:64767',
  '43e3219b1bce03b8:588229',
  '993a2817ae2a59f5:276294',
  '5e0ab198350dcab0:36740',
  '77cc5da1aa034904:173468',
  '461d0683cb6146e3:438663',
  'fc7bb718a33d5cea:32',
  '559cf745e7d5e542:10942',
  '4a0ad0b9f0d2fe68:8488',
  'f738644ab60efdf6:10681',
  '4385070169f5d58b:103016',
  'cfffd07f5b165b11:20815',
  '07bfaf431d09ddec:139006',
  '220052adce30cfb5:182788',
  '29dc190b436350e7:244772',
  '326a9f57a5b88cf3:23638',
  'cfde58b57db49a13:559927',
  'ca7658211fa094e9:410622',
  'ee09c694da22f45b:129941',
  'af062de0d0e82c37:356505',
  'a5c3fd019ec28faf:283218',
  '1cede87d9e0e287b:4401',
  '7d86ff428f66003a:25612',
  '3567ba6edac30534:58931',
  '1cac5c5efeb7b6e4:35855',
  '2cc1bdad4086867f:90480',
]

describe('zoomClusters output', () => {
  it('stays the same, byte for byte, as before the follower', () => {
    const seen = Array.from({ length: 60 }, (_, seed) => run(seed))
    expect(seen).toEqual(prints)
  })
})
