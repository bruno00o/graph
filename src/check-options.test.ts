import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GraphDefinitionOptions, Mark } from './index'

const items = [{ id: 'a', team: 'x' }]
const links = [{ id: 'ab', from: 'a', to: 'a' }]
const zones = [{ id: 'z', geometry: { x: 0, y: 0, radius: 1 } }]

type Loose = (data: unknown, options: object) => Mark

const warn = vi.fn()

async function library() {
  const { defineGraph, edges, groups, nodes } = await import('./index')
  const { shapes } = await import('./shapes')
  const define = (options: object) => defineGraph(options as GraphDefinitionOptions)
  return {
    define,
    nodes: (options: object) => (nodes as unknown as Loose)(items, options),
    groups: (options: object) => (groups as unknown as Loose)(items, { by: 'team', ...options }),
    shapes: (options: object) => (shapes as unknown as Loose)(zones, options),
    edges: (options: object) =>
      (edges as unknown as Loose)(links, { source: 'from', target: 'to', ...options }),
    settle: async () => {
      await import('./known-options')
      await Promise.resolve()
    },
  }
}

const said = () => warn.mock.calls.map(([message]) => message as string)

beforeEach(() => {
  vi.resetModules()
  vi.spyOn(console, 'warn').mockImplementation(warn)
})

afterEach(() => {
  vi.doUnmock('./dev')
  vi.doUnmock('./known-options')
  vi.restoreAllMocks()
  warn.mockReset()
})

describe('options that a definition ignores', () => {
  it('names a misplaced option of a mark and where it belongs', async () => {
    const { define, nodes, edges, settle } = await library()
    define({
      marks: [
        nodes({ label: { text: 'id', units: 'screen' }, maxWidth: 80, colour: 'team' }),
        edges({ ends: { source: { arrow: 'target' } }, directed: false }),
      ],
    })
    expect(warn).not.toHaveBeenCalled()
    await settle()
    expect(said()).toEqual([
      'graph: nodes() ignores label.units. Put units next to label, in the options of nodes().',
      'graph: nodes() ignores maxWidth. Put maxWidth in label.',
      'graph: nodes() ignores colour, which is not one of its options.',
      'graph: edges() ignores ends.source.arrow, which is not one of its options.',
      'graph: edges() ignores directed. Put directed in merge.',
    ])
  })

  it('tells groups() from nodes() and reads shapes()', async () => {
    const { define, nodes, groups, shapes, settle } = await library()
    define({
      marks: [
        nodes({ folded: true }),
        groups({ folded: true, min: 2, padding: 4 }),
        shapes({ wrap: true, container: {} }),
      ],
    })
    await settle()
    expect(said()).toEqual([
      'graph: nodes() ignores folded, which is not one of its options.',
      'graph: groups() ignores padding. Put padding in container.',
      'graph: shapes() ignores wrap. Put wrap in label.',
      'graph: shapes() ignores container, which is not one of its options.',
    ])
  })

  it('reads the options of the definition and the looks of its states', async () => {
    const { define, nodes, settle } = await library()
    define({
      marks: [nodes({ container: { label: { text: 'id', gap: 2 } } })],
      minZoom: 1,
      view: { padding: { left: 1, bottm: 2 }, wheel: 'pan' },
      states: {
        muted: { opacity: 0.2, colour: 'red' },
        live: { opacity: 1, nodes: { halo: { size: 4 } } },
      },
    })
    await settle()
    expect(said()).toEqual([
      'graph: nodes() ignores container.label.gap. Put gap next to label, in container.',
      'graph: defineGraph() ignores minZoom. Put minZoom in view.',
      'graph: defineGraph() ignores view.padding.bottm, which is not one of its options.',
      'graph: defineGraph() ignores view.wheel, which is not one of its options.',
      'graph: defineGraph() ignores states.muted.colour, which is not one of its options.',
      'graph: defineGraph() ignores states.live.opacity. Put opacity in nodes, edges, or shapes.',
      'graph: defineGraph() ignores states.live.nodes.halo.size, which is not one of its options.',
    ])
  })

  it('warns once per option, before and after the names are loaded', async () => {
    const { define, nodes, settle } = await library()
    define({ marks: [nodes({ colour: 'team' })] })
    define({ marks: [nodes({ colour: 'team' })] })
    await settle()
    define({ marks: [nodes({ colour: 'team', sise: 3 })] })
    expect(said()).toEqual([
      'graph: nodes() ignores colour, which is not one of its options.',
      'graph: nodes() ignores sise, which is not one of its options.',
    ])
  })

  it('stays quiet for known options, undefined values and objects it does not own', async () => {
    const { define, nodes, edges, groups, settle } = await library()
    class Rectangle {
      readonly minX = 0
      readonly minY = 0
      readonly maxX = 1
      readonly maxY = 1
      readonly label = 'mine'
    }
    define({
      marks: [
        nodes({ colour: undefined, label: 'id', badges: { topLeft: () => ({ nope: 1 }) } }),
        groups({ label: { text: 'value', placement: 'top' }, container: { padding: 4 } }),
        edges({ aggregate: { width: 2, label: { text: () => 'a' } }, merge: true }),
      ],
      unknown: undefined,
      view: { bounds: new Rectangle() },
      states: { selected: { stroke: 'red', others: { opacity: 0.2 } } },
      layout: { name: 'mine', incremental: true, start: () => ({ stop() {} }), extra: 1 },
      background: null,
      spread: true,
    })
    await settle()
    expect(warn).not.toHaveBeenCalled()
  })

  it('loads nothing in production', async () => {
    const loaded = vi.fn()
    vi.doMock('./dev', () => ({ dev: false }))
    vi.doMock('./known-options', () => {
      loaded()
      return { warnUnknownOptions: loaded }
    })
    const { define, nodes } = await library()
    define({ marks: [nodes({ colour: 'team' })] })
    await new Promise((done) => setTimeout(done, 20))
    expect(loaded).not.toHaveBeenCalled()
  })

  it('keeps working when the names cannot be loaded', async () => {
    vi.doMock('./known-options', () => {
      throw new Error('blocked')
    })
    const { define, nodes } = await library()
    define({ marks: [nodes({ colour: 'team' })] })
    await new Promise((done) => setTimeout(done, 20))
    define({ marks: [nodes({ colour: 'team' })] })
    expect(warn).not.toHaveBeenCalled()
  })
})
