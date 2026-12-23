import { atlasFontSize } from '../core/label-metrics'
import { startsBackward } from '../core/text-units'

const buffer = 3
const radius = 8
const cutoff = 0.25
const margin = 48
const baseline = 48
const canvasHeight = 88
const far = 1e20

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export interface DrawnRun {
  readonly data: Uint8ClampedArray
  readonly width: number
  readonly height: number
  readonly glyphTop: number
  readonly glyphLeft: number
  readonly glyphAdvance: number
}

function context2d(): Context | null {
  try {
    const canvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(1, canvasHeight)
        : document.createElement('canvas')
    canvas.height = canvasHeight
    return canvas.getContext('2d', { willReadFrequently: true }) as Context | null
  } catch {
    return null
  }
}

function squaredDistances(
  grid: Float64Array,
  start: number,
  stride: number,
  length: number,
  samples: Float64Array,
  sites: Int32Array,
  bounds: Float64Array,
): void {
  for (let q = 0; q < length; q++) samples[q] = grid[start + q * stride] as number
  let last = 0
  sites[0] = 0
  bounds[0] = Number.NEGATIVE_INFINITY
  bounds[1] = Number.POSITIVE_INFINITY
  for (let q = 1; q < length; q++) {
    const height = (samples[q] as number) + q * q
    let crossing = 0
    for (;;) {
      const site = sites[last] as number
      crossing = (height - (samples[site] as number) - site * site) / (2 * (q - site))
      if (crossing > (bounds[last] as number)) break
      last--
    }
    last++
    sites[last] = q
    bounds[last] = crossing
    bounds[last + 1] = Number.POSITIVE_INFINITY
  }
  let at = 0
  for (let q = 0; q < length; q++) {
    while ((bounds[at + 1] as number) < q) at++
    const site = sites[at] as number
    grid[start + q * stride] = (q - site) * (q - site) + (samples[site] as number)
  }
}

function transform(grid: Float64Array, width: number, height: number): void {
  const longest = Math.max(width, height)
  const samples = new Float64Array(longest)
  const sites = new Int32Array(longest)
  const bounds = new Float64Array(longest + 1)
  for (let x = 0; x < width; x++) squaredDistances(grid, x, width, height, samples, sites, bounds)
  for (let y = 0; y < height; y++)
    squaredDistances(grid, y * width, 1, width, samples, sites, bounds)
}

export function distanceField(
  alpha: (column: number, row: number) => number,
  width: number,
  height: number,
): Uint8ClampedArray {
  const outside = new Float64Array(width * height)
  const inside = new Float64Array(width * height)
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const at = row * width + column
      const covered = alpha(column, row) / 255
      const offset = 0.5 - covered
      outside[at] = covered === 0 ? far : covered === 1 ? 0 : Math.max(0, offset) ** 2
      inside[at] = covered === 0 ? 0 : covered === 1 ? far : Math.max(0, -offset) ** 2
    }
  }
  transform(outside, width, height)
  transform(inside, width, height)
  const data = new Uint8ClampedArray(width * height)
  for (let at = 0; at < data.length; at++) {
    const distance = Math.sqrt(outside[at] as number) - Math.sqrt(inside[at] as number)
    data[at] = Math.round(255 - 255 * (distance / radius + cutoff))
  }
  return data
}

export class RunPainter {
  readonly #context = context2d()
  #face = ''

  get ready(): boolean {
    return this.#context !== null
  }

  width(text: string, weight: number, family: string): number {
    const context = this.#context
    if (!context) return 0
    this.#use(context, weight, family, 1)
    return context.measureText(text).width
  }

  draw(text: string, weight: number, family: string, scale: number): DrawnRun | null {
    const context = this.#context
    if (!context) return null
    const advance = this.width(text, weight, family) * scale
    const canvas = context.canvas
    const width = Math.ceil(advance) + margin * 2
    if (canvas.width < width) {
      canvas.width = width
      this.#face = ''
    }
    this.#use(context, weight, family, scale)
    context.textAlign = 'left'
    context.direction = startsBackward(text) ? 'rtl' : 'ltr'
    context.clearRect(0, 0, canvas.width, canvasHeight)
    context.fillText(text, margin, baseline)
    const pixels = context.getImageData(0, 0, width, canvasHeight).data
    let left = width
    let right = -1
    let top = canvasHeight
    let bottom = -1
    for (let row = 0; row < canvasHeight; row++) {
      for (let column = 0; column < width; column++) {
        if (pixels[(row * width + column) * 4 + 3] === 0) continue
        left = Math.min(left, column)
        right = Math.max(right, column)
        top = Math.min(top, row)
        bottom = row
      }
    }
    if (right < 0) return null
    const boxWidth = right - left + 1 + buffer * 2
    const boxHeight = bottom - top + 1 + buffer * 2
    const alpha = (column: number, row: number): number => {
      const x = column - buffer + left
      const y = row - buffer + top
      if (x < left || x > right || y < top || y > bottom) return 0
      return pixels[(y * width + x) * 4 + 3] as number
    }
    return {
      data: distanceField(alpha, boxWidth, boxHeight),
      width: boxWidth,
      height: boxHeight,
      glyphTop: baseline - top,
      glyphLeft: left - margin,
      glyphAdvance: advance,
    }
  }

  #use(context: Context, weight: number, family: string, scale: number): void {
    const face = `normal ${weight} ${atlasFontSize * scale}px ${family}`
    if (face === this.#face) return
    context.font = face
    this.#face = face
  }
}
