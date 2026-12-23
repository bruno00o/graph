import { beforeEach, describe, expect, it, vi } from 'vitest'

const drawn: string[] = []
let painters = 0

vi.mock('@mapbox/tiny-sdf', () => ({
  default: class {
    draw() {
      return {
        data: new Uint8ClampedArray(18 * 18),
        width: 18,
        height: 18,
        glyphTop: 12,
        glyphLeft: 0,
        glyphAdvance: 12,
      }
    }
  },
}))

vi.mock('./run-painter', () => ({
  RunPainter: class {
    ready = true
    constructor() {
      painters++
    }
    width(text: string) {
      return text.length * 10
    }
    draw(text: string, _weight: number, _family: string, scale: number) {
      drawn.push(text)
      const width = Math.ceil(text.length * 10 * scale) + 6
      return {
        data: new Uint8ClampedArray(width * 30),
        width,
        height: 30,
        glyphTop: 20,
        glyphLeft: 0,
        glyphAdvance: text.length * 10 * scale,
      }
    }
  },
}))

const { atlasWidth, GlyphAtlas } = await import('./glyph-atlas')

beforeEach(() => {
  drawn.length = 0
})

describe('lines read from right to left', () => {
  it('are drawn whole, centered on their width', () => {
    const atlas = new GlyphAtlas('Sans', 4096)
    const line = atlas.line('שלום 12', 500)
    expect(line.width).toBe(70)
    expect(line.glyphs).toHaveLength(1)
    expect(line.glyphs[0]?.x).toBe(-3 - 35)
    expect(drawn).toEqual(['שלום 12'])
  })

  it('take no room in the atlas until they are shown', () => {
    const atlas = new GlyphAtlas('Sans', 4096)
    for (let at = 0; at < 5000; at++) atlas.line(`שלום עולם ${at}`, 500)
    expect(drawn).toHaveLength(0)
    expect(atlas.height).toBe(256)
    expect(atlas.generation).toBe(0)
    const line = atlas.line('שלום עולם 7', 500)
    expect(line.glyphs[0]?.glyph).toBe(line.glyphs[0]?.glyph)
    expect(drawn).toEqual(['שלום עולם 7'])
  })

  it('are drawn again after the atlas is cleared', () => {
    const atlas = new GlyphAtlas('Sans', 4096)
    const line = atlas.line('שלום', 500)
    expect(line.glyphs).toHaveLength(1)
    const before = painters
    atlas.reload(new Set(['sans']))
    expect(atlas.line('שלום', 500).glyphs).toHaveLength(1)
    expect(drawn).toEqual(['שלום', 'שלום'])
    expect(painters).toBe(before + 1)
  })

  it('are drawn smaller, then stretched, when wider than the atlas', () => {
    const atlas = new GlyphAtlas('Sans', 4096)
    const line = atlas.line('ש'.repeat(300), 500)
    const glyph = line.glyphs[0]?.glyph
    expect(line.width).toBe(3000)
    expect(glyph?.width).toBeLessThanOrEqual(atlasWidth)
    expect((glyph?.width ?? 0) * (glyph?.scale ?? 0)).toBeGreaterThanOrEqual(3000)
  })

  it('are cut on their measured width, ellipsis included', () => {
    const atlas = new GlyphAtlas('Sans', 4096)
    expect(atlas.fit('שלום עולם', 500, null, 90)).toBe('שלום עולם')
    expect(atlas.fit('שלום עולם', 500, null, 75)).toBe('שלום ע…')
    expect(atlas.fit('שלום עולם', 500, null, 60)).toBe('שלום…')
    expect(atlas.fit('שלום עולם', 500, null, 5)).toBe('…')
  })
})
