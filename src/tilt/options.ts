import { planeColor } from './tokens'

const defaultMaxPitch = (62 * Math.PI) / 180

/** Colors and name of the optional planes drawn by `stackedLayers`. @experimental */
export interface TiltPlanesOptions {
  /**
   * Fill color of the planes, as a CSS color for all of them or an object mapping a layer
   * name to its color. A layer missing from the object keeps the `plane-fill` theme token.
   */
  readonly fill?: string | Readonly<Record<string, string>> | undefined
  /**
   * Stroke color of the planes, as a CSS color for all of them or an object mapping a layer
   * name to its color. A layer missing from the object keeps the `plane-stroke` theme token.
   */
  readonly stroke?: string | Readonly<Record<string, string>> | undefined
  /**
   * Text drawn near a corner of each plane, on the plane, as a string for all of them or an
   * object mapping a layer name to its text. A layer missing from the object gets no text.
   * @default undefined
   */
  readonly label?: string | Readonly<Record<string, string>> | undefined
}

/** Options of `stackedLayers`. @experimental */
export interface TiltOptions {
  /**
   * Distance between layers at `maxPitch`, in world units, scaled by
   * `min(1, pitch / maxPitch)`. Layers coincide at pitch zero and when `maxPitch` is zero.
   * By default the maximum is
   * `clamp(max(spanX, spanY) / 6, 32, 240)`, where the spans are those of the graph bounds.
   * The value and every computed default height must stay finite when rounded to float32.
   */
  readonly gap?: number | undefined
  /**
   * Height of a layer at `maxPitch` in world units, by layer name, scaled by
   * `min(1, pitch / maxPitch)`. An omitted layer at index `i` in declaration order uses
   * `(i + 1) * gap`. Each value must stay
   * finite when rounded to float32.
   */
  readonly heights?: Readonly<Record<string, number>> | undefined
  /**
   * Largest pitch reached by the pointer and keyboard gestures, in radians, at least 0 and
   * strictly below `PI/2`. At `0`, pitch stays zero and the layers coincide. @default 62°
   */
  readonly maxPitch?: number | undefined
  /**
   * Draws a translucent quadrilateral per distinct layer height when pitch is nonzero, with
   * optional colors. @default true
   */
  readonly planes?: boolean | TiltPlanesOptions | undefined
}

export interface ResolvedTiltOptions {
  readonly gap: number | null
  readonly heights: Readonly<Record<string, number>>
  readonly maxPitch: number
  readonly planes: {
    readonly fill: string | Readonly<Record<string, string>>
    readonly stroke: string | Readonly<Record<string, string>>
    readonly label: string | Readonly<Record<string, string>> | null
  } | null
}

function positive(value: number, name: string): number {
  if (!(value > 0) || !Number.isFinite(value)) {
    throw new RangeError(`defineGraph: ${name} must be a positive number`)
  }
  return value
}

function planeValue(
  value: unknown,
  field: 'fill' | 'stroke' | 'label',
  layers: ReadonlySet<string>,
  marks: readonly object[] | null,
): string | Readonly<Record<string, string>> | undefined {
  if (value === undefined) return undefined
  if (typeof value === 'string') return value
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError(
      `defineGraph: tilt.planes.${field} must be a string or an object mapping a layer name to a string`,
    )
  }
  const out: Record<string, string> = {}
  for (const [name, given] of Object.entries(value)) {
    if (marks !== null && !layers.has(name)) {
      throw new TypeError(
        `defineGraph: tilt.planes.${field} refers to an undeclared layer: ${name}`,
      )
    }
    if (typeof given !== 'string') {
      throw new TypeError(`defineGraph: tilt.planes.${field}.${name} must be a string`)
    }
    out[name] = given
  }
  return Object.freeze(out)
}

export function resolveTiltOptions(
  input: unknown,
  marks: readonly object[] | null,
): ResolvedTiltOptions {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new TypeError('defineGraph: tilt must be an options object')
  }
  const given = input as TiltOptions
  const maxPitch = given.maxPitch === undefined ? defaultMaxPitch : given.maxPitch
  if (!Number.isFinite(maxPitch) || maxPitch < 0 || maxPitch >= Math.PI / 2) {
    throw new RangeError('defineGraph: tilt.maxPitch must be at least 0 and below PI/2')
  }
  const gap = given.gap === undefined ? null : positive(given.gap, 'tilt.gap')
  if (gap !== null && !Number.isFinite(Math.fround(gap))) {
    throw new RangeError('defineGraph: tilt.gap must be a finite float32 number')
  }
  const layers = new Set(
    marks
      ?.map((mark) => (mark as { readonly layer?: unknown }).layer)
      .filter((layer) => typeof layer === 'string'),
  )
  const heights: Record<string, number> = {}
  for (const [name, height] of Object.entries(given.heights ?? {})) {
    if (marks !== null && !layers.has(name)) {
      throw new TypeError(`defineGraph: tilt.heights refers to an undeclared layer: ${name}`)
    }
    if (
      typeof height !== 'number' ||
      !Number.isFinite(height) ||
      !Number.isFinite(Math.fround(height))
    ) {
      throw new RangeError(`defineGraph: tilt.heights.${name} must be a finite float32 number`)
    }
    heights[name] = height
  }
  if (gap !== null && marks !== null) {
    let at = 0
    for (const name of layers) {
      if (heights[name] === undefined && !Number.isFinite(Math.fround((at + 1) * gap))) {
        throw new RangeError(
          `defineGraph: tilt.gap produces a non-finite float32 height for layer ${name}`,
        )
      }
      at++
    }
  }
  const planeOption = given.planes
  if (
    planeOption !== undefined &&
    planeOption !== true &&
    planeOption !== false &&
    (typeof planeOption !== 'object' || planeOption === null || Array.isArray(planeOption))
  ) {
    throw new TypeError('defineGraph: tilt.planes must be true, false or an options object')
  }
  const planeGiven = typeof planeOption === 'object' && planeOption !== null ? planeOption : {}
  const planes =
    planeOption === false
      ? null
      : Object.freeze({
          fill: planeValue(planeGiven.fill, 'fill', layers, marks) ?? planeColor('plane-fill'),
          stroke:
            planeValue(planeGiven.stroke, 'stroke', layers, marks) ?? planeColor('plane-stroke'),
          label: planeValue(planeGiven.label, 'label', layers, marks) ?? null,
        })
  return Object.freeze({ gap, heights: Object.freeze(heights), maxPitch, planes })
}
