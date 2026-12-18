import { registerTiltEngine, type TiltDefinition } from '../core/tilt-engine'
import { createTiltEngineFactory } from './engine'
import { resolveTiltOptions, type TiltOptions } from './options'

export type { TiltOptions, TiltPlanesOptions } from './options'

function freezePlanes(value: string | Readonly<Record<string, string>> | undefined) {
  return typeof value === 'object' && value !== null ? Object.freeze({ ...value }) : value
}

/** Creates a stacked-layer engine for the `tilt` option of `defineGraph`. @experimental */
export function stackedLayers(options: TiltOptions = {}): TiltDefinition {
  resolveTiltOptions(options, null)
  const planes = options.planes
  const given = Object.freeze({
    gap: options.gap,
    heights: Object.freeze({ ...options.heights }),
    maxPitch: options.maxPitch,
    planes:
      typeof planes === 'object' && planes !== null
        ? Object.freeze({
            fill: freezePlanes(planes.fill),
            stroke: freezePlanes(planes.stroke),
            label: freezePlanes(planes.label),
          })
        : planes,
  })
  return registerTiltEngine(createTiltEngineFactory(given))
}
