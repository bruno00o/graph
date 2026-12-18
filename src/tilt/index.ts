import { registerTiltEngine, type TiltDefinition } from '../core/tilt-engine'
import { createTiltEngineFactory } from './engine'
import { resolveTiltOptions, type TiltOptions } from './options'

export type { TiltOptions, TiltPlanesOptions } from './options'

/** Creates a stacked-layer engine for the `tilt` option of `defineGraph`. @experimental */
export function stackedLayers(options: TiltOptions = {}): TiltDefinition {
  resolveTiltOptions(options, null)
  const given = Object.freeze({
    gap: options.gap,
    heights: Object.freeze({ ...options.heights }),
    maxPitch: options.maxPitch,
    planes:
      typeof options.planes === 'object' && options.planes !== null
        ? Object.freeze({ ...options.planes })
        : options.planes,
  })
  return registerTiltEngine(createTiltEngineFactory(given))
}
