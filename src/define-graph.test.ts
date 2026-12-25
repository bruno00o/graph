import { describe, expect, it } from 'vitest'
import { densityBundling } from './bundling'
import { MarkLayers } from './core/mark-layers'
import type { TiltDefinition, TiltEngine } from './core/tilt-engine'
import {
  defineGraph as definePublic,
  type EdgeBundling,
  type EdgeDash,
  type EdgeRouting,
  edges,
  type GraphDefinitionOptions,
  type Hull,
  hull,
  type KeyboardOptions,
  type LassoOptions,
  type LensOptions,
  type Mark,
  type NodeStateStyle,
  nodes,
  type StateKindStyles,
  type StateStyle,
} from './index'
import { type ResolvedDefinition, resolvedOf } from './resolved-definition'
import { orthogonalRouting } from './routing'
import { stackedLayers } from './tilt'

function defineGraph<S extends string = never, M extends Mark = never>(
  options: GraphDefinitionOptions<S, M>,
): ResolvedDefinition<S, M> {
  return resolvedOf(definePublic(options))
}

function engineOf(definition: { readonly tilt: TiltEngine | null }): TiltEngine {
  const engine = definition.tilt
  if (!engine) throw new Error('expected a tilt engine')
  return engine
}

const items = [{ id: 'a' }, { id: 'b' }]
const links = [{ id: 'ab', from: 'a', to: 'b' }]

describe('defineGraph', () => {
  it('keeps the marks in order', () => {
    const edgeMark = edges(links, { source: 'from', target: 'to' })
    const nodeMark = nodes(items)
    expect(defineGraph({ marks: [edgeMark, nodeMark] }).marks).toEqual([edgeMark, nodeMark])
  })

  it('fills interaction defaults', () => {
    expect(defineGraph({ marks: [] }).interaction).toEqual({
      pan: true,
      zoom: { speed: 1 },
      wheel: 'zoom',
      wheelGlide: 200,
      autoPan: { speed: 1 },
      select: 'multiple',
      drag: true,
      lasso: false,
      lassoModifier: 'Shift',
      lassoEdges: false,
      keyboard: true,
      keyboardZoom: true,
      keyboardFit: true,
      keyboardClear: true,
      fold: true,
      openMerges: false,
      lens: { radius: 120, zoom: 3, key: null },
    })
  })

  it('resolves keyboard options', () => {
    const resolve = (option: boolean | KeyboardOptions) => {
      const { keyboard, keyboardZoom, keyboardFit, keyboardClear } = defineGraph({
        marks: [],
        interaction: { keyboard: option },
      }).interaction
      return { keyboard, keyboardZoom, keyboardFit, keyboardClear }
    }
    expect(resolve(false).keyboard).toBe(false)
    expect(resolve({ fit: false })).toEqual({
      keyboard: true,
      keyboardZoom: true,
      keyboardFit: false,
      keyboardClear: true,
    })
  })

  it('resolves lasso options', () => {
    const resolve = (option: boolean | LassoOptions) => {
      const { lasso, lassoModifier, lassoEdges } = defineGraph({
        marks: [],
        interaction: { lasso: option },
      }).interaction
      return { lasso, lassoModifier, lassoEdges }
    }
    expect(resolve(true)).toEqual({ lasso: true, lassoModifier: 'Shift', lassoEdges: false })
    expect(resolve({ modifier: null, edges: true })).toEqual({
      lasso: true,
      lassoModifier: null,
      lassoEdges: true,
    })
    expect(resolve({ modifier: undefined, edges: undefined })).toEqual({
      lasso: true,
      lassoModifier: 'Shift',
      lassoEdges: false,
    })
    expect(() => resolve({ modifier: 'Alt' as 'Shift' })).toThrow(TypeError)
  })

  it('resolves lens options', () => {
    const lens = (option: boolean | LensOptions) =>
      defineGraph({ marks: [], interaction: { lens: option } }).interaction.lens
    expect(lens(true)).toEqual({ radius: 120, zoom: 3, key: 'Alt' })
    expect(lens({ radius: 80, zoom: 4, key: 'z' })).toEqual({ radius: 80, zoom: 4, key: 'z' })
    expect(lens({ key: null }).key).toBeNull()
    expect(() => lens({ radius: 0 })).toThrow(RangeError)
    expect(() => lens({ zoom: 0.5 })).toThrow(RangeError)
  })

  it('resolves zoom options', () => {
    expect(defineGraph({ marks: [], interaction: { zoom: false } }).interaction.zoom).toBe(false)
    expect(
      defineGraph({ marks: [], interaction: { zoom: { speed: 2 } } }).interaction.zoom,
    ).toEqual({
      speed: 2,
    })
    for (const speed of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => defineGraph({ marks: [], interaction: { zoom: { speed } } })).toThrow(RangeError)
      expect(() => defineGraph({ marks: [], interaction: { autoPan: { speed } } })).toThrow(
        RangeError,
      )
      expect(() => defineGraph({ marks: [], interaction: { wheelGlide: speed } })).toThrow(
        'defineGraph: interaction.wheelGlide must be a finite number, 0 or more',
      )
    }
  })

  it('resolves the wheel mode and auto-pan', () => {
    const definition = defineGraph({ marks: [], interaction: { wheel: 'page', autoPan: false } })
    expect(definition.interaction.wheel).toBe('page')
    expect(definition.interaction.autoPan).toBe(false)
    expect(
      defineGraph({ marks: [], interaction: { autoPan: { speed: 2 } } }).interaction.autoPan,
    ).toEqual({ speed: 2 })
    expect(() => defineGraph({ marks: [], interaction: { wheel: 'scroll' as 'page' } })).toThrow(
      TypeError,
    )
  })

  it('resolves view limits and rejects invalid ones', () => {
    const padding = { top: 32, right: 32, bottom: 32, left: 32 }
    expect(defineGraph({ marks: [] }).view).toEqual({
      minZoom: 0.001,
      maxZoom: 64,
      bounds: null,
      padding,
      fitLabels: false,
      autoFit: 'first',
      fitOnResize: false,
    })
    expect(defineGraph({ marks: [], view: { fitOnResize: true } }).view.fitOnResize).toBe(true)
    expect(defineGraph({ marks: [], view: { fitLabels: true } }).view.fitLabels).toBe(true)
    const rect = { minX: -10, minY: -20, maxX: 30, maxY: 40 }
    const limited = defineGraph({ marks: [], view: { minZoom: 0.5, maxZoom: 4, bounds: rect } })
    expect(limited.view).toMatchObject({ minZoom: 0.5, maxZoom: 4, bounds: rect })
    expect(Object.isFrozen(limited.view.bounds)).toBe(true)
    expect(defineGraph({ marks: [], view: { bounds: { margin: 80 } } }).view.bounds).toEqual({
      margin: 80,
    })
    expect(() => defineGraph({ marks: [], view: { minZoom: 2, maxZoom: 1 } })).toThrow(RangeError)
    expect(() => defineGraph({ marks: [], view: { minZoom: 0 } })).toThrow(RangeError)
    expect(() => defineGraph({ marks: [], view: { maxZoom: Number.NaN } })).toThrow(RangeError)
    expect(() =>
      defineGraph({ marks: [], view: { bounds: { minX: 1, minY: 0, maxX: 0, maxY: 1 } } }),
    ).toThrow(RangeError)
    expect(() =>
      defineGraph({ marks: [], view: { bounds: { margin: Number.POSITIVE_INFINITY } } }),
    ).toThrow(RangeError)
  })

  it('resolves the padding of fits and the automatic framing', () => {
    const sides = defineGraph({ marks: [], view: { padding: { right: 300, top: 8 } } }).view
    expect(sides.padding).toEqual({ top: 8, right: 300, bottom: 32, left: 32 })
    expect(Object.isFrozen(sides.padding)).toBe(true)
    const even = defineGraph({ marks: [], view: { padding: 0, autoFit: 'layouts' } }).view
    expect(even).toMatchObject({ padding: { top: 0, right: 0, bottom: 0, left: 0 } })
    expect(even.autoFit).toBe('layouts')
    expect(defineGraph({ marks: [], view: { autoFit: undefined } }).view.autoFit).toBe('first')
    expect(() => defineGraph({ marks: [], view: { padding: Number.NaN } })).toThrow(RangeError)
    expect(() =>
      defineGraph({ marks: [], view: { padding: { left: Number.POSITIVE_INFINITY } } }),
    ).toThrow(RangeError)
    const autoFit = 'always' as 'first'
    expect(() => defineGraph({ marks: [], view: { autoFit } })).toThrow(TypeError)
  })

  it('fills transition defaults and rejects durations that are not finite, 0 or more', () => {
    expect(defineGraph({ marks: [] }).transitions).toEqual({ positions: 120, layout: 400 })
    const instant = defineGraph({ marks: [], transitions: { positions: 0, layout: 0 } })
    expect(instant.transitions).toEqual({ positions: 0, layout: 0 })
    for (const wrong of [-5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => defineGraph({ marks: [], transitions: { positions: wrong } })).toThrow(
        RangeError,
      )
      expect(() => defineGraph({ marks: [], transitions: { layout: wrong } })).toThrow(RangeError)
      expect(() => defineGraph({ marks: [], time: { fade: wrong } })).toThrow(RangeError)
    }
  })

  it('returns a frozen definition', () => {
    const definition = defineGraph({ marks: [nodes(items)], states: { dimmed: { opacity: 0.2 } } })
    expect(Object.isFrozen(definition)).toBe(true)
    expect(Object.isFrozen(definition.marks)).toBe(true)
    expect(Object.isFrozen(definition.states)).toBe(true)
  })

  it('rejects values that are not marks', () => {
    expect(() => defineGraph({ marks: [{ type: 'lines' } as unknown as Mark] })).toThrow(TypeError)
  })

  it('resolves the background grid', () => {
    expect(defineGraph({ marks: [] }).background).toBeNull()
    expect(defineGraph({ marks: [], background: { grid: 'dots' } }).background).toEqual({
      grid: 'dots',
      spacing: 16,
      color: 'var(--graph-grid)',
      majorColor: 'var(--graph-grid-major)',
      adaptive: true,
    })
    expect(
      defineGraph({ marks: [], background: { grid: 'dots', adaptive: false } }).background
        ?.adaptive,
    ).toBe(false)
    expect(
      defineGraph({ marks: [], background: { grid: 'lines', spacing: 8, color: 'red' } })
        .background,
    ).toMatchObject({ spacing: 8, color: 'red' })
    for (const spacing of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => defineGraph({ marks: [], background: { grid: 'lines', spacing } })).toThrow(
        RangeError,
      )
    }
    expect(() => defineGraph({ marks: [], background: { grid: 'squares' as 'lines' } })).toThrow(
      TypeError,
    )
  })

  it('keeps the hulls in order and rejects other values', () => {
    const first = hull({ nodes: ['a'] })
    const second = hull({ state: 'selected' })
    const definition = defineGraph({ marks: [], hulls: [first, second] })
    expect(definition.hulls).toEqual([first, second])
    expect(Object.isFrozen(definition.hulls)).toBe(true)
    expect(() =>
      defineGraph({ marks: [], hulls: [{ nodes: ['a'] } as unknown as Hull<never>] }),
    ).toThrow(TypeError)
  })

  it('keeps the edge bundling and rejects other values', () => {
    expect(defineGraph({ marks: [] }).bundling).toBeNull()
    const bundling = densityBundling({ strength: 0.5 })
    expect(defineGraph({ marks: [], bundling }).bundling).toBe(bundling)
    expect(bundling.strength).toBe(0.5)
    expect(bundling.options).toEqual({ radius: 0.06, iterations: 12 })
    expect(densityBundling({ strength: 4, radius: Number.NaN }).strength).toBe(1)
    expect(densityBundling({ radius: Number.NaN }).options).toEqual({
      radius: 0.06,
      iterations: 12,
    })
    expect(() =>
      defineGraph({ marks: [], bundling: { name: 'other' } as unknown as EdgeBundling }),
    ).toThrow(TypeError)
  })

  it('keeps the edge routing, apart from bundling', () => {
    expect(defineGraph({ marks: [] }).routing).toBeNull()
    const routing = orthogonalRouting({ radius: 4, gap: -3, spacing: Number.NaN })
    expect(defineGraph({ marks: [], routing }).routing).toBe(routing)
    expect(routing.radius).toBe(4)
    expect(routing.options).toEqual({ gap: 0, spacing: 6, axis: 'auto' })
    expect(orthogonalRouting().maxEdges).toBe(50_000)
    expect(() => orthogonalRouting({ axis: 'diagonal' as 'auto' })).toThrow(TypeError)
    expect(() =>
      defineGraph({ marks: [], routing: { name: 'other' } as unknown as EdgeRouting }),
    ).toThrow(TypeError)
    expect(() => defineGraph({ marks: [], routing, bundling: densityBundling() })).toThrow(
      TypeError,
    )
  })

  it('treats options set to undefined as left out', () => {
    const given = defineGraph({
      marks: [],
      scales: { color: undefined, size: undefined },
      states: { muted: { opacity: 0.4, halo: undefined }, selected: { raise: undefined } },
      layout: undefined,
      relayout: undefined,
      interaction: {
        zoom: { speed: undefined },
        autoPan: undefined,
        wheel: undefined,
        lens: { radius: undefined, key: undefined },
      },
      view: { minZoom: undefined, bounds: undefined },
      transitions: { positions: undefined },
      background: { grid: 'dots', spacing: undefined, color: undefined },
      hulls: undefined,
      bundling: undefined,
      routing: undefined,
      bridges: { size: undefined },
      time: { fade: undefined },
      support: undefined,
      pixelRatio: undefined,
    })
    const left = defineGraph({
      marks: [],
      scales: {},
      states: { muted: { opacity: 0.4 }, selected: {} },
      interaction: { zoom: {}, lens: {} },
      view: {},
      transitions: {},
      background: { grid: 'dots' },
      bridges: {},
      time: {},
    })
    expect(given).toStrictEqual(left)
    expect(Object.keys(given.states.muted ?? {})).toEqual(['opacity'])
    expect(densityBundling({ radius: undefined, strength: undefined }).options).toEqual(
      densityBundling().options,
    )
    expect(orthogonalRouting({ axis: undefined, gap: undefined }).options).toEqual(
      orthogonalRouting().options,
    )
  })

  it('resolves the bridges', () => {
    expect(defineGraph({ marks: [] }).bridges).toBeNull()
    expect(defineGraph({ marks: [], bridges: false }).bridges).toBeNull()
    expect(defineGraph({ marks: [], bridges: true }).bridges).toEqual({
      shape: 'arc',
      size: 8,
      maxEdges: 100_000,
    })
    expect(
      defineGraph({ marks: [], bridges: { shape: 'gap', size: 4, maxEdges: 10.5 } }).bridges,
    ).toEqual({ shape: 'gap', size: 4, maxEdges: 10 })
    expect(
      defineGraph({ marks: [], bridges: { maxEdges: Number.POSITIVE_INFINITY } }).bridges?.maxEdges,
    ).toBe(2 ** 31)
    for (const size of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => defineGraph({ marks: [], bridges: { size } })).toThrow(RangeError)
    }
    for (const maxEdges of [-1, Number.NaN]) {
      expect(() => defineGraph({ marks: [], bridges: { maxEdges } })).toThrow(RangeError)
    }
    expect(() => defineGraph({ marks: [], bridges: { shape: 'hop' as 'arc' } })).toThrow(TypeError)
  })

  it('resolves the tilt options', () => {
    expect(defineGraph({ marks: [] }).tilt).toBeNull()
    expect(defineGraph({ marks: [], tilt: false }).tilt).toBeNull()
    expect(defineGraph({ marks: [], tilt: null }).tilt).toBeNull()
    const layered = nodes(items, { layer: 'a' })
    const definition = defineGraph({
      marks: [layered],
      tilt: stackedLayers({ gap: 120, heights: { a: 240 }, planes: { fill: 'red' } }),
    })
    const engine = engineOf(definition)
    expect(Object.isFrozen(engine)).toBe(true)
    expect(Object.isFrozen(stackedLayers())).toBe(true)
    const layers = new MarkLayers()
    layers.setMarks(definition.marks)
    const layout = engine.layout(layers, { bounds: { minX: 0, minY: 0, maxX: 600, maxY: 300 } })
    expect(layout.engine).toBe(engine)
    expect(layout.gap).toBe(120)
    expect([...layout.layerHeights]).toEqual([240])
    expect(layout.planes).toEqual([
      {
        height: 240,
        name: 'a',
        hidden: false,
        fill: 'red',
        stroke: 'var(--graph-plane-stroke, #6e8d8b)',
        label: null,
      },
    ])
    const automatic = engineOf(defineGraph({ marks: [layered], tilt: stackedLayers() }))
    const automaticLayout = automatic.layout(layers, {
      bounds: { minX: 0, minY: 0, maxX: 600, maxY: 300 },
    })
    expect(automaticLayout.gap).toBe(100)
    expect([...automaticLayout.layerHeights]).toEqual([100])
    expect(automaticLayout.planes).toEqual([
      {
        height: 100,
        name: 'a',
        hidden: false,
        fill: 'var(--graph-plane-fill, #6e8d8b1a)',
        stroke: 'var(--graph-plane-stroke, #6e8d8b)',
        label: null,
      },
    ])
    const noPlanes = engineOf(
      defineGraph({ marks: [layered], tilt: stackedLayers({ planes: false }) }),
    )
    expect(noPlanes.layout(layers, { bounds: null }).planes).toBeNull()
    const withPlanes = engineOf(
      defineGraph({ marks: [layered], tilt: stackedLayers({ planes: true }) }),
    )
    expect(withPlanes.layout(layers, { bounds: null }).planes).toEqual([
      {
        height: 32,
        name: 'a',
        hidden: false,
        fill: 'var(--graph-plane-fill, #6e8d8b1a)',
        stroke: 'var(--graph-plane-stroke, #6e8d8b)',
        label: null,
      },
    ])
    const named = engineOf(
      defineGraph({
        marks: [layered],
        tilt: stackedLayers({
          planes: { fill: { a: 'red' }, stroke: { a: 'blue' }, label: { a: 'Floor' } },
        }),
      }),
    )
    expect(named.layout(layers, { bounds: null }).planes).toEqual([
      { height: 32, name: 'a', hidden: false, fill: 'red', stroke: 'blue', label: 'Floor' },
    ])
    const namedAll = engineOf(
      defineGraph({
        marks: [layered],
        tilt: stackedLayers({ planes: { fill: 'red', stroke: 'blue', label: 'Floor' } }),
      }),
    )
    expect(namedAll.layout(layers, { bounds: null }).planes).toEqual([
      { height: 32, name: 'a', hidden: false, fill: 'red', stroke: 'blue', label: 'Floor' },
    ])
    const second = nodes(items, { layer: 'b' })
    const twoLayers = new MarkLayers()
    twoLayers.setMarks([layered, second])
    const partial = engineOf(
      defineGraph({
        marks: [layered, second],
        tilt: stackedLayers({ planes: { fill: { b: 'red' }, label: { b: 'Floor' } } }),
      }),
    )
    expect(partial.layout(twoLayers, { bounds: null }).planes).toEqual([
      {
        height: 32,
        name: 'a',
        hidden: false,
        fill: 'var(--graph-plane-fill, #6e8d8b1a)',
        stroke: 'var(--graph-plane-stroke, #6e8d8b)',
        label: null,
      },
      {
        height: 64,
        name: 'b',
        hidden: false,
        fill: 'red',
        stroke: 'var(--graph-plane-stroke, #6e8d8b)',
        label: 'Floor',
      },
    ])
    layers.filter(new Set(['a']))
    expect(named.layout(layers, { bounds: null }).planes?.[0]?.hidden).toBe(true)
    layers.filter(new Set())
    expect(named.layout(layers, { bounds: null }).planes?.[0]?.hidden).toBe(false)
  })

  it('rejects a tilt that does not come from stackedLayers', () => {
    expect(() => defineGraph({ marks: [], tilt: true as unknown as TiltDefinition })).toThrow(
      'defineGraph: tilt must come from stackedLayers() of @bruno00o/graph/tilt',
    )
    expect(() =>
      defineGraph({ marks: [], tilt: { gap: 120 } as unknown as TiltDefinition }),
    ).toThrow(TypeError)
    for (const tilt of ['yes', [], 0, '']) {
      expect(() => defineGraph({ marks: [], tilt: tilt as unknown as TiltDefinition })).toThrow(
        TypeError,
      )
    }
  })

  it('rejects invalid stackedLayers options', () => {
    for (const gap of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => stackedLayers({ gap })).toThrow(
        'defineGraph: tilt.gap must be a positive number',
      )
    }
    expect(() => stackedLayers({ gap: 1e39 })).toThrow(
      'defineGraph: tilt.gap must be a finite float32 number',
    )
    expect(() =>
      defineGraph({ marks: [], tilt: stackedLayers({ heights: { missing: 10 } }) }),
    ).toThrow('defineGraph: tilt.heights refers to an undeclared layer: missing')
    const layered = nodes(items, { layer: 'a' })
    const other = nodes(items, { layer: 'b' })
    expect(() =>
      defineGraph({ marks: [layered, other], tilt: stackedLayers({ gap: 3e38 }) }),
    ).toThrow('defineGraph: tilt.gap produces a non-finite float32 height for layer b')
    for (const height of [Number.NaN, Number.POSITIVE_INFINITY, 1e39, -1e39]) {
      expect(() => stackedLayers({ heights: { a: height } })).toThrow(
        'defineGraph: tilt.heights.a must be a finite float32 number',
      )
    }
    expect(() => stackedLayers({ heights: { a: 'high' as unknown as number } })).toThrow(RangeError)
    expect(() => stackedLayers({ planes: 'yes' as unknown as true })).toThrow(
      'defineGraph: tilt.planes must be true, false or an options object',
    )
    expect(() => stackedLayers({ planes: null as unknown as true })).toThrow(TypeError)
    expect(() =>
      defineGraph({
        marks: [nodes(items, { layer: 'a' })],
        tilt: stackedLayers({ planes: { fill: { missing: 'red' } } }),
      }),
    ).toThrow('defineGraph: tilt.planes.fill refers to an undeclared layer: missing')
    expect(() =>
      defineGraph({
        marks: [nodes(items, { layer: 'a' })],
        tilt: stackedLayers({ planes: { label: { missing: 'Floor' } } }),
      }),
    ).toThrow('defineGraph: tilt.planes.label refers to an undeclared layer: missing')
    expect(() => stackedLayers({ planes: { fill: 4 as unknown as string } })).toThrow(
      'defineGraph: tilt.planes.fill must be a string or an object mapping a layer name to a string',
    )
    expect(() => stackedLayers({ planes: { stroke: { a: 4 as unknown as string } } })).toThrow(
      'defineGraph: tilt.planes.stroke.a must be a string',
    )
  })

  it('resolves the pixel ratio', () => {
    expect(defineGraph({ marks: [] }).pixelRatio).toBe('auto')
    expect(defineGraph({ marks: [], pixelRatio: 'auto' }).pixelRatio).toBe('auto')
    expect(defineGraph({ marks: [], pixelRatio: 'device' }).pixelRatio).toBe('device')
    expect(defineGraph({ marks: [], pixelRatio: 1.5 }).pixelRatio).toBe(1.5)
    for (const ratio of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => defineGraph({ marks: [], pixelRatio: ratio })).toThrow(RangeError)
    }
    expect(() => defineGraph({ marks: [], pixelRatio: 'screen' as 'auto' })).toThrow(TypeError)
    expect(() => defineGraph({ marks: [], pixelRatio: true as unknown as 'auto' })).toThrow(
      TypeError,
    )
  })

  it('limits the number of free states', () => {
    const states = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [`s${i}`, { opacity: 0.5 }]),
    )
    expect(() => defineGraph({ marks: [], states })).toThrow(RangeError)
    const { s29: _, ...fewer } = states
    expect(() =>
      defineGraph({ marks: [], states: { ...fewer, selected: { halo: false } } }),
    ).not.toThrow()
  })

  it('limits the free states and their partial looks to the bits they have', () => {
    const many: Record<string, NodeStateStyle> = Object.fromEntries(
      Array.from({ length: 29 }, (_, i) => [`s${i}`, { opacity: 0.5 }]),
    )
    many['s0'] = { opacity: 0.5, partial: { opacity: 0.6 } }
    expect(() => defineGraph({ marks: [], states: many })).toThrow(RangeError)
    const { s28: _, ...fewer } = many
    expect(() => defineGraph({ marks: [], states: fewer })).not.toThrow()
  })

  it('keeps partial looks for the edges of free states', () => {
    expect(() =>
      defineGraph({ marks: [], states: { down: { nodes: { partial: { opacity: 0.5 } } } } }),
    ).toThrow(TypeError)
    expect(() =>
      defineGraph({ marks: [], states: { down: { shapes: { partial: { opacity: 0.5 } } } } }),
    ).toThrow(TypeError)
    expect(() =>
      defineGraph({
        marks: [],
        states: { down: { others: { partial: { opacity: 0.5 } } as never } },
      }),
    ).toThrow(TypeError)
    expect(() =>
      defineGraph({ marks: [], states: { selected: { partial: { opacity: 0.5 } } } }),
    ).toThrow(TypeError)
    expect(() =>
      defineGraph({
        marks: [],
        states: { down: { edges: { partial: { hide: true } as never } } },
      }),
    ).toThrow(TypeError)
    expect(() =>
      defineGraph({
        marks: [],
        states: { down: { edges: { partial: 'low' as never } } },
      }),
    ).toThrow(TypeError)
    const definition = defineGraph({
      marks: [],
      states: { down: { edges: { stroke: 'red', partial: { opacity: 0.6 } } } },
    })
    const edges = (definition.states.down as StateKindStyles).edges
    expect(edges?.partial).toEqual({ opacity: 0.6 })
    expect(Object.isFrozen(edges?.partial)).toBe(true)
    const every = defineGraph({
      marks: [],
      states: { down: { opacity: 0.5, partial: { strokeWidth: 3 } } },
    })
    expect((every.states.down as NodeStateStyle).partial).toEqual({ strokeWidth: 3 })
  })

  it('refuses an unknown dash of a state, in others and in partial too', () => {
    for (const dash of ['wavy', null, 1, 'toString'] as unknown as EdgeDash[]) {
      const states = [
        { found: { dash } },
        { found: { others: { dash } } },
        { found: { partial: { dash } } },
        { found: { edges: { dash } } },
        { found: { shapes: { others: { dash } } } },
      ]
      for (const each of states) {
        expect(() => defineGraph({ marks: [], states: each })).toThrow(
          "defineGraph: the dash of a state must be 'solid', 'dashed' or 'dotted'",
        )
      }
    }
    const definition = resolvedOf(
      defineGraph({
        marks: [],
        states: { found: { dash: 'dotted', others: { dash: undefined } } },
      }),
    )
    expect(definition.states.found).toEqual({ dash: 'dotted', others: {} })
  })

  it('checks the halo width of states and freezes the halo', () => {
    for (const width of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => defineGraph({ marks: [], states: { found: { halo: { width } } } })).toThrow(
        RangeError,
      )
      expect(() =>
        defineGraph({ marks: [], states: { found: { others: { halo: { width } } } } }),
      ).toThrow(RangeError)
    }
    const definition = defineGraph({
      marks: [],
      states: { found: { halo: { color: 'red', width: 0 } } },
    })
    const halo = (definition.states.found as StateStyle | undefined)?.halo
    expect(halo).toEqual({ color: 'red', width: 0 })
    expect(Object.isFrozen(halo)).toBe(true)
  })

  it('checks layer names and their count', () => {
    const link = { source: 'from', target: 'to' } as const
    expect(() => defineGraph({ marks: [edges(links, { ...link, layer: '' })] })).toThrow(TypeError)
    expect(() => defineGraph({ marks: [nodes(items, { layer: 1 as unknown as string })] })).toThrow(
      TypeError,
    )
    const many = Array.from({ length: 129 }, (_, at) =>
      edges(links, { ...link, layer: at === 128 ? 'last' : undefined }),
    )
    expect(() => defineGraph({ marks: many })).toThrow(RangeError)
    expect(() => defineGraph({ marks: many.slice(1) })).not.toThrow()
  })

  it('resolves the support states among the free states', () => {
    const states = { carrier: { halo: true }, carried: { opacity: 0.5 } }
    expect(defineGraph({ marks: [] }).support).toBeNull()
    expect(defineGraph({ marks: [], states, support: { carriers: 'carrier' } }).support).toEqual({
      carriers: 'carrier',
      carried: null,
    })
    expect(defineGraph({ marks: [], states, support: { carried: null } }).support).toBeNull()
    expect(() =>
      defineGraph({
        marks: [],
        states,
        support: { carriers: 'selected' as unknown as 'carrier' },
      }),
    ).toThrow(TypeError)
  })
})

describe('follow option', () => {
  const followed = [
    { id: 'f', from: 'a', to: 'b', over: ['e1'], via: [[100, 100] as [number, number]] },
  ]
  const carried = [{ id: 'e1', from: 'a', to: 'b', via: [[100, 100] as [number, number]] }]

  it('refuses follow combined with merge on the same edge mark', () => {
    expect(() =>
      defineGraph({
        marks: [edges(followed, { source: 'from', target: 'to', follow: 'over', merge: true })],
      }),
    ).toThrow(TypeError)
    expect(() =>
      defineGraph({
        marks: [
          edges(followed, {
            source: 'from',
            target: 'to',
            follow: 'over',
            merge: { by: 'id' },
          }),
        ],
      }),
    ).toThrow(TypeError)
  })

  it('refuses follow combined with waypoints on the same edge mark', () => {
    expect(() =>
      defineGraph({
        marks: [
          edges(followed, { source: 'from', target: 'to', follow: 'over', waypoints: 'via' }),
        ],
      }),
    ).toThrow(TypeError)
  })

  it('refuses followLane without follow on the same edge mark', () => {
    expect(() =>
      defineGraph({
        marks: [edges(links, { source: 'from', target: 'to', followLane: { gap: 8 } })],
      }),
    ).toThrow(TypeError)
  })

  it('accepts follow alone or beside other marks', () => {
    expect(() =>
      defineGraph({
        marks: [
          edges(carried, { source: 'from', target: 'to', waypoints: 'via' }),
          edges(followed, { source: 'from', target: 'to', follow: 'over' }),
          nodes(items, { size: 8 }),
        ],
      }),
    ).not.toThrow()
  })
})
