import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { createGraph } from '../headless'
import type { GraphCore } from '../host/graph-instance'
import type { RenderFrame } from '../host/renderer'
import { edges, nodes } from '../marks'
import { fakeRenderer } from '../testing/dom'
import { exportPng } from '.'

vi.mock('@mapbox/tiny-sdf', () => ({
  default: class {
    draw() {
      return {
        data: new Uint8ClampedArray(30 * 34),
        width: 30,
        height: 34,
        glyphWidth: 24,
        glyphHeight: 28,
        glyphTop: 20,
        glyphLeft: 0,
        glyphAdvance: 12,
      }
    }
  },
}))

const real = { renderer: false }
const canvases: unknown[] = []
const frames: RenderFrame[] = []
let destroyed = 0

vi.mock('../webgl/renderer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../webgl/renderer')>()
  return {
    ...actual,
    createWebglRenderer: (canvas: OffscreenCanvas, invalidate?: () => void) => {
      if (real.renderer) return actual.createWebglRenderer(canvas, invalidate)
      canvases.push(canvas)
      return {
        ...fakeRenderer(),
        render: (frame: RenderFrame) => {
          frames.push(frame)
          return -1
        },
        destroy: () => {
          destroyed++
        },
      }
    },
  }
})

let webgl = true

function fakeGl(canvas: FakeOffscreen): object {
  return {
    MAX_VIEWPORT_DIMS: 1,
    MAX_RENDERBUFFER_SIZE: 2,
    getParameter: (name: number) => (name === 1 ? new Int32Array([8192, 8192]) : 8192),
    get drawingBufferWidth() {
      return canvas.width
    },
    get drawingBufferHeight() {
      return canvas.height
    },
    readPixels: () => {},
    isContextLost: () => false,
  }
}

class FakeOffscreen {
  width: number
  height: number
  constructor(width: number, height: number) {
    this.width = width
    this.height = height
  }
  getContext(kind: string): object | null {
    return kind === 'webgl2' && webgl ? fakeGl(this) : null
  }
}

let graph: GraphCore | null = null

beforeEach(() => {
  real.renderer = false
  webgl = true
  canvases.length = 0
  frames.length = 0
  destroyed = 0
  vi.stubGlobal('OffscreenCanvas', FakeOffscreen)
  vi.stubGlobal('devicePixelRatio', 2)
})

afterEach(() => {
  graph?.destroy()
  graph = null
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function settledGraph(): Promise<GraphCore> {
  graph = createGraph({
    definition: defineGraph({
      marks: [
        nodes(
          [
            { id: 'a', x: 0, y: 0 },
            { id: 'b', x: 120, y: 40 },
          ],
          { x: 'x', y: 'y', label: 'id' },
        ),
        edges([{ id: 'ab', from: 'a', to: 'b' }], { source: 'from', target: 'to' }),
      ],
      layout: null,
    }),
  })
  await graph.settled()
  return graph
}

describe('exportPng of a graph made by createGraph', () => {
  it('draws on an OffscreenCanvas of its own, one pixel per CSS pixel', async () => {
    const shown = await settledGraph()
    const blob = await exportPng(shown, { region: 'graph' })
    expect(blob.type).toBe('image/png')
    expect(canvases).toHaveLength(1)
    expect(canvases[0]).toBeInstanceOf(FakeOffscreen)
    expect(frames.length).toBeGreaterThan(0)
    expect(frames[0]?.pixelRatio).toBe(1)
    expect(destroyed).toBe(1)
  })

  it('keeps the ratio a call asks for', async () => {
    const shown = await settledGraph()
    await exportPng(shown, { region: 'graph', pixelRatio: 2 })
    expect(frames[0]?.pixelRatio).toBe(2)
    frames.length = 0
    await exportPng(shown, { region: 'graph', pixelRatio: 'device' })
    expect(frames[0]?.pixelRatio).toBe(2)
  })

  it('draws a large image in tiles', async () => {
    const shown = await settledGraph()
    await exportPng(shown, { region: 'graph', size: { width: 5000 }, labels: 'none' })
    const widths = frames.map((frame) => frame.width)
    expect(widths).toContain(4096)
    expect(widths).toContain(5000 - 4096)
  })

  it('does not wait for fonts that are already loaded', async () => {
    const shown = await settledGraph()
    vi.stubGlobal('fonts', { status: 'loaded', ready: new Promise(() => {}) })
    await expect(exportPng(shown, { region: 'graph' })).resolves.toBeInstanceOf(Blob)
  })

  it('waits for fonts that are loading', async () => {
    const shown = await settledGraph()
    let ready = (): void => {}
    const fonts = { status: 'loading', ready: new Promise<void>((resolve) => (ready = resolve)) }
    vi.stubGlobal('fonts', fonts)
    let done = false
    const exported = exportPng(shown, { region: 'graph' }).then(() => {
      done = true
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(done).toBe(false)
    expect(frames).toHaveLength(0)
    ready()
    await exported
    expect(done).toBe(true)
  })

  it('rejects with a NotSupportedError without WebGL2', async () => {
    const shown = await settledGraph()
    real.renderer = true
    webgl = false
    await expect(exportPng(shown)).rejects.toMatchObject({
      name: 'NotSupportedError',
      message: expect.stringContaining('exportPng needs WebGL2'),
    })
  })

  it('rejects with a TypeError without OffscreenCanvas', async () => {
    const shown = await settledGraph()
    vi.stubGlobal('OffscreenCanvas', undefined)
    await expect(exportPng(shown)).rejects.toThrow(TypeError)
    await expect(exportPng(shown)).rejects.toThrow('server-side extracts guide')
    expect(canvases).toHaveLength(0)
  })

  it('rejects for a destroyed graph', async () => {
    const shown = await settledGraph()
    shown.destroy()
    await expect(exportPng(shown)).rejects.toThrow('graph: cannot export a destroyed graph')
  })
})
