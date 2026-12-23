import { describe, expect, it } from 'vitest'
import { BufferCopies } from './buffer-copies'
import {
  expandRecords,
  FlatDraws,
  pairedTriangles,
  repeatTriangles,
  stripTriangles,
} from './flat-draws'
import type { Attribute } from './gl'
import { cornerEdge } from './shaders'

interface Pointer {
  buffer: object | null
  size: number
  type: number
  integer: boolean
  stride: number
  offset: number
}

const constants = {
  ARRAY_BUFFER: 1,
  ELEMENT_ARRAY_BUFFER: 2,
  TRIANGLES: 3,
  UNSIGNED_INT: 4,
  FLOAT: 5,
  DYNAMIC_DRAW: 6,
  STATIC_DRAW: 7,
  BYTE: 8,
  UNSIGNED_BYTE: 9,
  SHORT: 10,
  UNSIGNED_SHORT: 11,
  HALF_FLOAT: 12,
}

function fakeGl(locations: Readonly<Record<string, number>>) {
  const data = new Map<object, Uint8Array>()
  const arrays = new Map<object, { pointers: Map<number, Pointer>; elements: object | null }>()
  let array: { pointers: Map<number, Pointer>; elements: object | null } | null = null
  let bound: object | null = null
  const draws: { count: number; pointers: Map<number, Pointer>; elements: object | null }[] = []
  const pointer = (
    location: number,
    size: number,
    type: number,
    integer: boolean,
    stride: number,
    offset: number,
  ) => {
    array?.pointers.set(location, { buffer: bound, size, type, integer, stride, offset })
  }
  const gl = {
    ...constants,
    createBuffer: () => ({}),
    deleteBuffer: (buffer: object) => data.delete(buffer),
    bindBuffer(target: number, buffer: object | null) {
      if (target === constants.ARRAY_BUFFER) bound = buffer
      else if (array) array.elements = buffer
    },
    bufferData(target: number, source: ArrayBufferView) {
      const buffer = target === constants.ARRAY_BUFFER ? bound : array?.elements
      if (!buffer) return
      data.set(buffer, new Uint8Array(source.buffer, source.byteOffset, source.byteLength).slice())
    },
    createVertexArray() {
      const made = {}
      arrays.set(made, { pointers: new Map(), elements: null })
      return made
    },
    deleteVertexArray: (vao: object) => arrays.delete(vao),
    bindVertexArray(vao: object | null) {
      array = vao ? (arrays.get(vao) ?? null) : null
    },
    enableVertexAttribArray() {},
    vertexAttribDivisor() {},
    vertexAttribPointer: (l: number, s: number, t: number, _n: boolean, st: number, o: number) =>
      pointer(l, s, t, false, st, o),
    vertexAttribIPointer: (l: number, s: number, t: number, st: number, o: number) =>
      pointer(l, s, t, true, st, o),
    getAttribLocation: (_program: object, name: string) => locations[name] ?? -1,
    drawElements(_mode: number, count: number) {
      if (!array) return
      draws.push({ count, pointers: new Map(array.pointers), elements: array.elements })
    },
  }
  const read = (draw: (typeof draws)[number], location: number, vertex: number): number[] => {
    const at = draw.pointers.get(location)
    const bytes = at?.buffer ? data.get(at.buffer) : undefined
    if (!at || !bytes) return []
    const stride = at.stride || at.size * 4
    const view = new DataView(bytes.buffer)
    return Array.from({ length: at.size }, (_, component) => {
      const offset = at.offset + vertex * stride + component * 4
      return at.type === constants.FLOAT
        ? view.getFloat32(offset, true)
        : view.getUint32(offset, true)
    })
  }
  const vertices = (draw: (typeof draws)[number], location: number): number[][] => {
    const elements = draw.elements ? data.get(draw.elements) : undefined
    if (!elements) return []
    const indices = new Uint32Array(elements.buffer, 0, draw.count)
    return Array.from(indices, (index) => read(draw, location, index))
  }
  return { gl: gl as unknown as WebGL2RenderingContext, draws, vertices }
}

function instancedTriangles(corners: number[][], records: number[][], count: number) {
  const corner: number[][] = []
  const record: number[][] = []
  const strip = stripTriangles(corners.length, count)
  for (const index of strip) {
    corner.push(corners[index % corners.length] ?? [])
    record.push(records[Math.floor(index / corners.length)] ?? [])
  }
  return { corner, record }
}

describe('flat draws', () => {
  it('turns triangle strips into triangles that keep their winding', () => {
    expect([...stripTriangles(4, 2)]).toEqual([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7])
    expect([...stripTriangles(5, 1)]).toEqual([0, 1, 2, 2, 1, 3, 2, 3, 4])
  })

  it('leaves out the quads of a strip that stay on one station', () => {
    const corners = Float32Array.of(0, -1, 0, 1, 1, -1, 1, 1, 1, -1, 1, 1, 2, -1, 2, 1)
    expect([...pairedTriangles(corners, 2)]).toEqual([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7])
    expect(pairedTriangles(cornerEdge, 3).length).toBe(18)
    expect([...pairedTriangles(cornerEdge, 3, [2])].slice(12, 18)).toEqual([6, 7, 8, 8, 7, 9])
    expect(pairedTriangles(cornerEdge, 3, [1, 2]).length).toBe(30)
    expect([...repeatTriangles(Uint32Array.of(0, 1, 2), 4, 2)]).toEqual([0, 1, 2, 4, 5, 6])
  })

  it('repeats each instance record once per vertex', () => {
    expect([...expandRecords(Uint32Array.of(7, 9), 1, 3, true, 2)]).toEqual([7, 7, 7, 9, 9, 9])
    expect([...expandRecords(Uint32Array.of(1, 2, 3, 4), 2, 2, true, 2)]).toEqual([
      1, 2, 1, 2, 3, 4, 3, 4,
    ])
    expect([...expandRecords(Uint32Array.of(5, 6, 7), 1, 3, false, 2)]).toEqual([5, 6, 7, 5, 6, 7])
  })

  it('draws the same vertices as an instanced strip', () => {
    const { gl, draws, vertices } = fakeGl({ corner: 0, instance: 1 })
    const copies = new BufferCopies()
    const flat = new FlatDraws(gl, copies)
    const corners = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]
    const cornerBuffer = gl.createBuffer()
    const cornerData = new Float32Array(corners.flat())
    copies.keep(cornerBuffer, cornerData)
    const indexBuffer = gl.createBuffer()
    const indexData = Uint32Array.of(4, 0, 9, 2)
    copies.keep(indexBuffer, indexData)
    const attributes: Attribute[] = [
      { name: 'corner', buffer: cornerBuffer, size: 2, type: gl.FLOAT, divisor: 0 },
      {
        name: 'instance',
        buffer: indexBuffer,
        size: 1,
        type: gl.UNSIGNED_INT,
        integer: true,
        divisor: 1,
      },
    ]
    const vao = gl.createVertexArray()
    copies.arrays.set(vao, attributes)
    expect(flat.handles(vao)).toBe(true)
    const program = {} as WebGLProgram
    flat.draw(vao, program, 4, 3)
    expect(draws).toHaveLength(1)
    const draw = draws[0]
    if (!draw) return
    const expected = instancedTriangles(
      corners,
      [...indexData].map((value) => [value]),
      3,
    )
    expect(vertices(draw, 0)).toEqual(expected.corner)
    expect(vertices(draw, 1)).toEqual(expected.record)
  })

  it('follows new data and splits long draws', () => {
    const { gl, draws, vertices } = fakeGl({ corner: 0, instance: 1 })
    const copies = new BufferCopies()
    const flat = new FlatDraws(gl, copies)
    const corners = Array.from({ length: 12 }, (_, index) => [index, -index, index * 2])
    const cornerBuffer = gl.createBuffer()
    copies.keep(cornerBuffer, new Float32Array(corners.flat()))
    const indexBuffer = gl.createBuffer()
    copies.keep(indexBuffer, Uint32Array.of(1, 2))
    const vao = gl.createVertexArray()
    copies.arrays.set(vao, [
      { name: 'corner', buffer: cornerBuffer, size: 3, type: gl.FLOAT, divisor: 0 },
      {
        name: 'instance',
        buffer: indexBuffer,
        size: 1,
        type: gl.UNSIGNED_INT,
        integer: true,
        divisor: 1,
      },
    ])
    const program = {} as WebGLProgram
    flat.draw(vao, program, 12, 2)
    const many = Uint32Array.from({ length: 30_000 }, (_, index) => 30_000 - index)
    copies.keep(indexBuffer, many)
    flat.draw(vao, program, 12, many.length)
    expect(draws.length).toBe(3)
    const [, first, second] = draws
    if (!first || !second) return
    const per = first.count / 30
    expect(per + second.count / 30).toBe(many.length)
    expect(vertices(second, 1)[0]).toEqual([many[per]])
    expect(vertices(first, 0).slice(0, 3)).toEqual([corners[0], corners[1], corners[2]])
  })

  it('draws a slice of the instances, in short and long draws', () => {
    const { gl, draws, vertices } = fakeGl({ corner: 0, instance: 1 })
    const copies = new BufferCopies()
    const flat = new FlatDraws(gl, copies)
    const cornerBuffer = gl.createBuffer()
    copies.keep(cornerBuffer, new Float32Array(24))
    const indexBuffer = gl.createBuffer()
    copies.keep(
      indexBuffer,
      Uint32Array.from({ length: 60_000 }, (_, index) => index + 7),
    )
    const vao = gl.createVertexArray()
    copies.arrays.set(vao, [
      { name: 'corner', buffer: cornerBuffer, size: 2, type: gl.FLOAT, divisor: 0 },
      {
        name: 'instance',
        buffer: indexBuffer,
        size: 1,
        type: gl.UNSIGNED_INT,
        integer: true,
        divisor: 1,
      },
    ])
    const program = {} as WebGLProgram
    const drawn = (from: number, count: number) => {
      draws.length = 0
      flat.draw(vao, program, 12, count, from)
      const instances = draws.flatMap((draw) => vertices(draw, 1).filter((_, at) => at % 30 === 0))
      return instances.map(([value]) => value)
    }
    expect(drawn(3, 2)).toEqual([10, 11])
    const long = drawn(20_000, 40_000)
    expect(draws.length).toBe(2)
    expect(long).toEqual(Array.from({ length: 40_000 }, (_, index) => index + 20_007))
  })

  it('draws the triangles given for a corner buffer', () => {
    const { gl, draws, vertices } = fakeGl({ corner: 0, instance: 1 })
    const copies = new BufferCopies()
    const corners = Float32Array.of(0, -1, 0, 1, 1, -1, 1, 1, 1, -1, 1, 1, 2, -1, 2, 1)
    const cornerBuffer = gl.createBuffer()
    const flat = new FlatDraws(gl, copies, [cornerBuffer])
    copies.keep(cornerBuffer, corners)
    flat.arrows({ alive: Uint8Array.of(1, 0), arrow: Uint8Array.of(0, 3), capacity: 2 })
    const indexBuffer = gl.createBuffer()
    copies.keep(indexBuffer, Uint32Array.of(3, 5))
    const vao = gl.createVertexArray()
    copies.arrays.set(vao, [
      { name: 'corner', buffer: cornerBuffer, size: 2, type: gl.FLOAT, divisor: 0 },
      {
        name: 'instance',
        buffer: indexBuffer,
        size: 1,
        type: gl.UNSIGNED_INT,
        integer: true,
        divisor: 1,
      },
    ])
    flat.draw(vao, {} as WebGLProgram, 8, 2)
    const draw = draws[0]
    expect(draw?.count).toBe(24)
    if (!draw) return
    expect(vertices(draw, 1)).toEqual([...Array(12).fill([3]), ...Array(12).fill([5])])
    expect(vertices(draw, 0).slice(6, 9)).toEqual([
      [1, -1],
      [1, 1],
      [2, -1],
    ])
  })

  it('keeps the joints of an edge strip that some live edge needs for its arrows', () => {
    const { gl, draws } = fakeGl({ corner: 0, instance: 1 })
    const copies = new BufferCopies()
    const cornerBuffer = gl.createBuffer()
    const flat = new FlatDraws(gl, copies, [cornerBuffer])
    copies.keep(cornerBuffer, cornerEdge)
    const indexBuffer = gl.createBuffer()
    copies.keep(indexBuffer, Uint32Array.of(0, 1))
    const vao = gl.createVertexArray()
    copies.arrays.set(vao, [
      { name: 'corner', buffer: cornerBuffer, size: 3, type: gl.FLOAT, divisor: 0 },
      { name: 'instance', buffer: indexBuffer, size: 1, type: gl.UNSIGNED_INT, divisor: 1 },
    ])
    const vertices = cornerEdge.length / 3
    const counts = [
      [0, 0, 1, 1],
      [0, 2, 1, 1],
      [3, 2, 0, 1],
      [1, 2, 1, 1],
    ].map(([a, b, aliveA, aliveB]) => {
      flat.arrows({
        alive: Uint8Array.of(aliveA ?? 0, aliveB ?? 0),
        arrow: Uint8Array.of(a ?? 0, b ?? 0),
        capacity: 2,
      })
      flat.draw(vao, {} as WebGLProgram, vertices, 2)
      return (draws.at(-1)?.count ?? 0) / 2
    })
    expect(counts).toEqual([18, 24, 24, 30])
  })

  it('keeps a copy of the data that later writes leave alone', () => {
    const copies = new BufferCopies()
    const buffer = {} as WebGLBuffer
    const data = Uint8Array.of(9, 1, 2, 3, 4, 5)
    copies.keep(buffer, data.subarray(1))
    data.fill(0)
    const first = copies.buffers.get(buffer)
    expect(first?.version).toBe(0)
    expect([...new Uint8Array(first?.words.buffer ?? new ArrayBuffer(0))]).toEqual([
      1, 2, 3, 4, 5, 0, 0, 0,
    ])
    copies.keep(buffer, Float32Array.of(1))
    expect(copies.buffers.get(buffer)?.version).toBe(1)
  })

  it('leaves untracked buffers to instanced draws', () => {
    const { gl } = fakeGl({ corner: 0, instance: 1 })
    const copies = new BufferCopies()
    const flat = new FlatDraws(gl, copies)
    const tracked = gl.createBuffer()
    copies.keep(tracked, new Float32Array(8))
    const vao = gl.createVertexArray()
    copies.arrays.set(vao, [
      { name: 'corner', buffer: tracked, size: 2, type: gl.FLOAT, divisor: 0 },
      { name: 'instance', buffer: gl.createBuffer(), size: 1, type: gl.UNSIGNED_INT, divisor: 1 },
    ])
    expect(flat.handles(vao)).toBe(false)
    expect(flat.handles(gl.createVertexArray())).toBe(false)
  })
})
