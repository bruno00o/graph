import type { Key } from '../types'

export function earlierPlaces(
  keysOf: readonly Key[],
  groups: readonly (readonly Key[])[],
): Int32Array {
  const placeOf = new Map<Key, number>()
  groups.forEach((group, place) => {
    for (const key of group) placeOf.set(key, place)
  })
  return Int32Array.from(keysOf, (key) => placeOf.get(key) ?? -1)
}

export function startOf(before: Int32Array): Int32Array {
  const first = new Map<number, number>()
  return before.map((place, p) => {
    if (place < 0) return p
    const at = first.get(place) ?? p
    first.set(place, at)
    return at
  })
}

export function keptPlaces(partOf: Int32Array, ranked: Int32Array, before: Int32Array): Int32Array {
  const count = ranked.length
  const shared = new Map<number, number>()
  before.forEach((place, p) => {
    if (place < 0 || place >= count) return
    const pair = (ranked[partOf[p] ?? 0] ?? 0) * count + place
    shared.set(pair, (shared.get(pair) ?? 0) + 1)
  })
  const kept = new Int32Array(count).fill(-1)
  const taken = new Uint8Array(count)
  const pairs = [...shared].sort((a, b) => b[1] - a[1] || a[0] - b[0])
  for (const [pair] of pairs) {
    const rank = Math.floor(pair / count)
    const place = pair % count
    if ((kept[rank] ?? 0) >= 0 || taken[place] === 1) continue
    kept[rank] = place
    taken[place] = 1
  }
  let free = 0
  for (let rank = 0; rank < count; rank++) {
    if ((kept[rank] ?? 0) >= 0) continue
    while (taken[free] === 1) free++
    kept[rank] = free++
  }
  return ranked.map((rank) => kept[rank] ?? rank)
}
