import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { exportSvg } from '../export'
import { grid } from '../layouts'
import { edges, nodes } from '../marks'
import { createGraph } from './index'

const items = ['Alpha', 'Bravo', 'Charlie', 'Delta'].map((label) => ({ id: label, label }))
const links = items.slice(1).map((item, at) => ({
  id: `e${at}`,
  source: items[at]?.id ?? '',
  target: item.id,
}))

function graphOf(measureText?: (text: string) => number) {
  return createGraph({
    definition: defineGraph({
      marks: [
        nodes(items, { label: { text: (item) => item.label, background: true }, size: 30 }),
        edges(links, { source: (link) => link.source, target: (link) => link.target }),
      ],
      layout: grid(),
    }),
    measureText,
  })
}

async function svgOf(measureText?: (text: string) => number): Promise<string> {
  const graph = graphOf(measureText)
  await graph.settled()
  const svg = await exportSvg(graph, { region: 'graph' })
  graph.destroy()
  return svg
}

interface FakeContext {
  font: string
  measureText(text: string): { width: number }
}

function fakeCanvas(context: FakeContext | null, created: string[]) {
  return class {
    constructor(width: number, height: number) {
      created.push(`${width}x${height}`)
    }

    getContext(kind: string): FakeContext | null {
      return kind === '2d' ? context : null
    }
  }
}

function wideContext(fonts: string[]): FakeContext {
  const context: FakeContext = {
    font: '',
    measureText(text) {
      fonts.push(context.font)
      return { width: text.length * 24 * 1.4 }
    },
  }
  return context
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('createGraph text measure', () => {
  it('estimates with Arial where there is no canvas', async () => {
    const estimated = await svgOf()
    const sans = await svgOf((text) => text.length * 0.5)
    expect(estimated).not.toBe(sans)
    expect(await svgOf()).toBe(estimated)
  })

  it('measures with the canvas of a browser or worker, in the font of the theme', async () => {
    const estimated = await svgOf()
    const fonts: string[] = []
    const created: string[] = []
    vi.stubGlobal('OffscreenCanvas', fakeCanvas(wideContext(fonts), created))
    const measured = await svgOf()
    expect(measured).not.toBe(estimated)
    expect(fonts.length).toBeGreaterThan(0)
    expect(new Set(fonts)).toEqual(
      new Set(['normal 500 24px Arial, "Liberation Sans", Helvetica, sans-serif']),
    )
  })

  it('keeps an explicit measure over the canvas', async () => {
    const fonts: string[] = []
    const explicit = await svgOf((text) => text.length * 0.6)
    vi.stubGlobal('OffscreenCanvas', fakeCanvas(wideContext(fonts), []))
    expect(await svgOf((text) => text.length * 0.6)).toBe(explicit)
    expect(fonts).toEqual([])
  })

  it('falls back to the estimate when the canvas has no 2d context', async () => {
    const estimated = await svgOf()
    vi.stubGlobal('OffscreenCanvas', fakeCanvas(null, []))
    expect(await svgOf()).toBe(estimated)
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        constructor() {
          throw new TypeError('no canvas')
        }
      },
    )
    expect(await svgOf()).toBe(estimated)
  })
})
