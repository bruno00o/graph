import { describe, expect, it } from 'vitest'
import { EdgeColumns } from '../core/columns'
import { EdgePaths } from '../core/edge-paths'
import { EdgeWaypoints } from '../core/edge-waypoints'
import { fixedCross } from './bundle-glsl'
import { createBundlePass } from './bundle-pass'
import { SliceArrays } from './mark-slices'

interface Upload {
  readonly row: number
  readonly rows: number
  readonly data: Uint32Array
}

function setup() {
  const whole: Uint32Array[] = []
  const parts: Upload[] = []
  const lists: Uint32Array[] = []
  const methods: Record<string, (...args: unknown[]) => unknown> = {
    createTexture: () => ({}),
    createBuffer: () => ({}),
    createProgram: () => ({}),
    createShader: () => ({}),
    createVertexArray: () => ({}),
    getProgramParameter: () => true,
    getShaderParameter: () => true,
    bufferData: (_target, data) => {
      if (data instanceof Uint32Array && data.length > 0) lists.push(data.slice())
    },
    texImage2D: (...args) => {
      const data = args[8]
      if (data instanceof Uint32Array) whole.push(data.slice())
    },
    texSubImage2D: (...args) => {
      const data = args[8]
      if (data instanceof Uint32Array) {
        parts.push({ row: Number(args[3]), rows: Number(args[5]), data: data.slice() })
      }
    },
  }
  const gl = new Proxy(methods, {
    get: (target, name) =>
      typeof name === 'string' && /^[A-Z]/.test(name)
        ? 0
        : (target[name as string] ?? (() => undefined)),
  }) as unknown as WebGL2RenderingContext
  const buffer = {} as WebGLBuffer
  const pass = createBundlePass(
    gl,
    {},
    () => {},
    (source) => source,
    buffer,
    buffer,
    new SliceArrays(gl),
  )
  const fixed = new EdgeWaypoints()
  fixed.reserve(4096)
  const paths = new EdgePaths()
  paths.reserve(4096)
  paths.fixed = fixed
  return { pass, fixed, paths, whole, parts, lists }
}

describe('bundle pass', () => {
  it('sends only the rows whose edges start or stop crossing', () => {
    const { pass, fixed, paths, whole, parts } = setup()
    for (const edge of [3, 1500, 4000]) fixed.set(edge, [{ x: 1, y: 2 }])
    expect(pass.sync(paths)).toBe(true)
    expect(whole).toHaveLength(1)
    expect(pass.sync(paths)).toBe(false)
    fixed.cross(1500, true)
    expect(pass.sync(paths)).toBe(true)
    expect(pass.sync(paths)).toBe(false)
    expect(whole).toHaveLength(1)
    expect(parts).toHaveLength(1)
    const sent = parts[0] as Upload
    expect([sent.row, sent.rows]).toEqual([1, 1])
    expect((sent.data[(1500 - 1024) * 4] ?? 0) & fixedCross).not.toBe(0)
    fixed.cross(1500, false)
    expect(pass.sync(paths)).toBe(true)
    expect(((parts[1] as Upload).data[(1500 - 1024) * 4] ?? 0) & fixedCross).toBe(0)
    fixed.cross(3, true)
    fixed.set(4000, [{ x: 3, y: 4 }])
    expect(pass.sync(paths)).toBe(true)
    expect(whole).toHaveLength(2)
    expect((whole[1]?.[12] ?? 0) & fixedCross).not.toBe(0)
    expect(parts).toHaveLength(2)
  })

  it('draws the edges of the asked mark only, also after an edge changes mark', () => {
    const { pass, fixed, paths, lists } = setup()
    const edges = new EdgeColumns()
    edges.reserve(8)
    for (const edge of [1, 2, 5]) fixed.set(edge, [{ x: 1, y: 2 }])
    const drawn = (slot: number) => {
      const found: number[] = []
      pass.drawFixed(
        (_program, _vao, count, _vertices, _piece, first = 0) => {
          found.push(...(lists.at(-1) ?? new Uint32Array(0)).subarray(first, first + count))
        },
        slot,
        false,
      )
      return found
    }
    edges.slot.set([0, 3, 0, 0, 0, 3])
    pass.sync(paths, edges)
    expect([drawn(0), drawn(3), drawn(1)]).toEqual([[2], [1, 5], []])
    const sent = lists.length
    pass.moved(4)
    pass.sync(paths, edges)
    expect(lists.length).toBe(sent)
    edges.slot[1] = 0
    pass.moved(1)
    pass.sync(paths, edges)
    expect([drawn(0), drawn(3)]).toEqual([[1, 2], [5]])
  })

  it('forgets the crossing of a cleared edge', () => {
    const { fixed } = setup()
    fixed.cross(7, true)
    fixed.clear(7)
    expect(fixed.crossed).toBe(0)
    expect(fixed.crossing[7]).toBe(0)
  })
})
