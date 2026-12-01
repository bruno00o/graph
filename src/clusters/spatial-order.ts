function spread(value: number): number {
  let bits = value & 0xffff
  bits = (bits | (bits << 8)) & 0x00ff00ff
  bits = (bits | (bits << 4)) & 0x0f0f0f0f
  bits = (bits | (bits << 2)) & 0x33333333
  bits = (bits | (bits << 1)) & 0x55555555
  return bits
}

export function spatialOrder(placed: Int32Array, x: Float64Array, y: Float64Array): Int32Array {
  const count = placed.length
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (let at = 0; at < count; at++) {
    const node = placed[at] ?? 0
    const px = x[node] ?? 0
    const py = y[node] ?? 0
    if (px < minX) minX = px
    if (px > maxX) maxX = px
    if (py < minY) minY = py
    if (py > maxY) maxY = py
  }
  const extent = Math.max(maxX - minX, maxY - minY)
  const scale = extent > 0 && Number.isFinite(extent) ? 65535 / extent : 0
  const codes = new Uint32Array(count)
  for (let at = 0; at < count; at++) {
    const node = placed[at] ?? 0
    const qx = Math.floor(((x[node] ?? 0) - minX) * scale)
    const qy = Math.floor(((y[node] ?? 0) - minY) * scale)
    codes[at] = (spread(qx) | (spread(qy) << 1)) >>> 0
  }
  let order = Int32Array.from({ length: count }, (_, at) => at)
  let swap = new Int32Array(count)
  const counts = new Int32Array(65537)
  for (let shift = 0; shift < 32; shift += 16) {
    counts.fill(0)
    for (let at = 0; at < count; at++) {
      const bucket = ((codes[order[at] ?? 0] ?? 0) >>> shift) & 0xffff
      counts[bucket + 1] = (counts[bucket + 1] ?? 0) + 1
    }
    for (let bucket = 0; bucket < 65536; bucket++) {
      counts[bucket + 1] = (counts[bucket + 1] ?? 0) + (counts[bucket] ?? 0)
    }
    for (let at = 0; at < count; at++) {
      const item = order[at] ?? 0
      const bucket = ((codes[item] ?? 0) >>> shift) & 0xffff
      const to = counts[bucket] ?? 0
      swap[to] = item
      counts[bucket] = to + 1
    }
    const next = order
    order = swap
    swap = next
  }
  const sorted = new Int32Array(count)
  for (let at = 0; at < count; at++) sorted[at] = placed[order[at] ?? 0] ?? 0
  return sorted
}
