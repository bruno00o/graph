import type { SizeScale } from '../types'

export const sizeSlots = 128
export const sizeRuleShift = 13
export const defaultSizeGrowth = 1.25
export const defaultSizeMin = 0.5
export const defaultSizeMax = 2

export interface SizeScaleOptions {
  readonly sizeScale?: SizeScale | undefined
}

export function sizeFactor(
  zoom: number,
  logZoom: number,
  exponent: number,
  min: number,
  max: number,
): number {
  const power = (Math.log2(zoom) - logZoom) * exponent
  const factor = Number.isNaN(power) ? 1 : 2 ** power
  return Math.min(max, Math.max(min, factor))
}

function finitePositive(value: unknown): value is number {
  return typeof value === 'number' && value > 0 && value < Number.POSITIVE_INFINITY
}

export function checkSizeScale(caller: string, options: SizeScaleOptions): void {
  const scale: unknown = options.sizeScale
  if (scale === undefined) return
  if (typeof scale !== 'object' || scale === null) {
    throw new TypeError(`${caller}: sizeScale must be an object`)
  }
  const { zoom, growth, min, max } = scale as SizeScale
  if (zoom !== undefined && !finitePositive(zoom)) {
    throw new RangeError(`${caller}: sizeScale.zoom must be a finite number above 0`)
  }
  if (growth !== undefined && !finitePositive(growth)) {
    throw new RangeError(`${caller}: sizeScale.growth must be a finite number above 0`)
  }
  if (min !== undefined && !(finitePositive(min) && min <= 1)) {
    throw new RangeError(`${caller}: sizeScale.min must be a number above 0 and at most 1`)
  }
  if (max !== undefined && !(finitePositive(max) && max >= 1)) {
    throw new RangeError(`${caller}: sizeScale.max must be a finite number of 1 or more`)
  }
}

export class SizeScales {
  readonly rules: Float32Array = SizeScales.#none()
  version = 0
  any = false
  readonly #zoom: Float64Array = new Float64Array(sizeSlots + 1).fill(Number.NaN)
  readonly #factor: Float64Array = new Float64Array(sizeSlots + 1).fill(1)
  #mostZoom = Number.NaN
  #most = 1

  static #none(): Float32Array {
    const rules = new Float32Array(sizeSlots * 4)
    for (let slot = 0; slot < sizeSlots; slot++) {
      rules[slot * 4 + 2] = 1
      rules[slot * 4 + 3] = 1
    }
    return rules
  }

  set(list: readonly (SizeScale | undefined)[]): boolean {
    let changed = false
    let any = false
    const rules = this.rules
    for (let slot = 0; slot < sizeSlots; slot++) {
      const scale = list[slot]
      const logZoom = Math.fround(scale ? Math.log2(scale.zoom ?? 1) : 0)
      const exponent = Math.fround(scale ? Math.log2(scale.growth ?? defaultSizeGrowth) : 0)
      const min = Math.fround(scale ? (scale.min ?? defaultSizeMin) : 1)
      const max = Math.fround(scale ? (scale.max ?? defaultSizeMax) : 1)
      if (scale) any = true
      const base = slot * 4
      if (
        rules[base] === logZoom &&
        rules[base + 1] === exponent &&
        rules[base + 2] === min &&
        rules[base + 3] === max
      ) {
        continue
      }
      rules[base] = logZoom
      rules[base + 1] = exponent
      rules[base + 2] = min
      rules[base + 3] = max
      changed = true
    }
    if (!changed) return false
    this.any = any
    this.version++
    this.#zoom.fill(Number.NaN)
    this.#mostZoom = Number.NaN
    return true
  }

  factor(rule: number, zoom: number): number {
    if (rule === 0) return 1
    if (this.#zoom[rule] === zoom) return this.#factor[rule] ?? 1
    const base = (rule - 1) * 4
    const rules = this.rules
    const factor = sizeFactor(
      zoom,
      rules[base] ?? 0,
      rules[base + 1] ?? 0,
      rules[base + 2] ?? 1,
      rules[base + 3] ?? 1,
    )
    this.#zoom[rule] = zoom
    this.#factor[rule] = factor
    return factor
  }

  most(zoom: number): number {
    if (!this.any) return 1
    if (this.#mostZoom === zoom) return this.#most
    let most = 1
    for (let rule = 1; rule <= sizeSlots; rule++) most = Math.max(most, this.factor(rule, zoom))
    this.#mostZoom = zoom
    this.#most = most
    return most
  }
}

export function sizeRuleOf(slot: number, scale: SizeScale | undefined): number {
  return scale !== undefined && slot < sizeSlots ? slot + 1 : 0
}
