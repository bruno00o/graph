import { afterEach, describe, expect, it, vi } from 'vitest'
import { distanceField, RunPainter } from './run-painter'

const letterWidth = 10
const calls: { text: string; direction: string; font: string }[] = []

class FakeCanvas {
  height = 0
  #width = 1
  #context: { font: string } | null = null
  #ink: readonly [number, number] = [0, 0]

  get width() {
    return this.#width
  }

  set width(value: number) {
    this.#width = value
    if (this.#context) this.#context.font = '10px reset'
  }

  getContext() {
    const size = (font: string) => Number(/([\d.]+)px/.exec(font)?.[1]) / 24
    const context = {
      canvas: this,
      font: '',
      direction: '',
      measureText: (text: string) => ({
        width: text.length * letterWidth * size(context.font),
        actualBoundingBoxRight: letterWidth,
      }),
      clearRect: () => {},
      fillText: (text: string, x: number) => {
        calls.push({ text, direction: context.direction, font: context.font })
        const width = text.trim().length * letterWidth * size(context.font)
        this.#ink = [x, x + Math.floor(width)]
      },
      getImageData: (_x: number, _y: number, width: number, height: number) => {
        const data = new Uint8ClampedArray(width * height * 4)
        for (let row = 30; row < 48; row++)
          for (let column = this.#ink[0]; column < this.#ink[1]; column++)
            data[(row * width + column) * 4 + 3] = 255
        return { data }
      },
    }
    this.#context = context
    return context
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  calls.length = 0
})

describe('distanceField', () => {
  it('gives the distance to the nearest covered pixel, as an exhaustive search does', () => {
    let seed = 7
    const next = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    const width = 23
    const height = 17
    for (let round = 0; round < 20; round++) {
      const covered = Array.from({ length: width * height }, () => next() < 0.15)
      const field = distanceField((x, y) => (covered[y * width + x] ? 255 : 0), width, height)
      const nearest = (at: number, wanted: boolean) => {
        let best = Number.POSITIVE_INFINITY
        covered.forEach((value, other) => {
          if (value !== wanted) return
          const dx = (other % width) - (at % width)
          const dy = Math.floor(other / width) - Math.floor(at / width)
          best = Math.min(best, Math.hypot(dx, dy))
        })
        return best
      }
      covered.forEach((value, at) => {
        const distance = value ? -nearest(at, false) : nearest(at, true)
        const expected = Math.max(0, Math.min(255, 255 - 255 * (distance / 8 + 0.25)))
        expect(Math.abs((field[at] ?? 0) - expected)).toBeLessThanOrEqual(0.51)
      })
    }
  })

  it('places the edge inside a pixel covered in part', () => {
    const at = (alpha: number) => distanceField((x) => (x < 4 ? 255 : x === 4 ? alpha : 0), 9, 1)[4]
    expect(at(64)).toBeLessThan(at(128) ?? 0)
    expect(at(128)).toBeLessThan(at(200) ?? 0)
  })
})

describe('RunPainter', () => {
  it('finds the ink in the pixels, not in the box the browser announces', () => {
    vi.stubGlobal('OffscreenCanvas', FakeCanvas)
    const drawn = new RunPainter().draw('Nœud عقدة', 500, 'Sans', 1)
    expect(drawn?.width).toBe(9 * letterWidth + 6)
    expect(drawn?.height).toBe(18 + 6)
    expect(drawn?.glyphTop).toBe(18)
    expect(drawn?.glyphLeft).toBe(0)
    expect(drawn?.glyphAdvance).toBe(90)
  })

  it('reads a line in the direction of its first letter, in the face of the label', () => {
    vi.stubGlobal('OffscreenCanvas', FakeCanvas)
    const painter = new RunPainter()
    for (const text of ['Nœud עולם', '12 שלום', 'مرحبا A']) painter.draw(text, 700, 'Sans', 1)
    expect(calls.map((call) => call.direction)).toEqual(['ltr', 'rtl', 'rtl'])
    expect(new Set(calls.map((call) => call.font))).toEqual(new Set(['normal 700 24px Sans']))
  })

  it('draws nothing without a canvas or without ink', () => {
    vi.stubGlobal('OffscreenCanvas', FakeCanvas)
    expect(new RunPainter().draw('  ', 500, 'Sans', 1)).toBeNull()
    vi.stubGlobal('OffscreenCanvas', undefined)
    const painter = new RunPainter()
    expect(painter.ready).toBe(false)
    expect(painter.draw('שלום', 500, 'Sans', 1)).toBeNull()
  })
})
