import { describe, expect, it } from 'vitest'
import { MarkSlices, SliceArrays } from './mark-slices'

describe('mark slices', () => {
  it('groups a list by mark and keeps its order inside each mark', () => {
    const slices = new MarkSlices()
    const marks = [2, 0, 2, 0, 5]
    const sorted = slices.sort(Uint32Array.of(4, 3, 0, 2, 1), (index) => marks[index] ?? 0)
    const of = (slot: number) => {
      const first = slices.first(slot)
      return [...sorted.subarray(first, first + slices.count(slot))]
    }
    expect(of(0)).toEqual([3, 1])
    expect(of(2)).toEqual([0, 2])
    expect(of(5)).toEqual([4])
    for (const slot of [1, 3, 9]) expect(slices.count(slot)).toBe(0)
  })

  it('gives back the list of a single mark and forgets the marks before', () => {
    const slices = new MarkSlices()
    slices.sort(Uint32Array.of(0, 1), (index) => index)
    const list = Uint32Array.of(3, 1, 2)
    expect(slices.sort(list, () => 1)).toBe(list)
    expect([slices.first(1), slices.count(1), slices.count(0)]).toEqual([0, 3, 0])
    slices.sort(new Uint32Array(0), () => 1)
    expect(slices.count(1)).toBe(0)
  })

  it('moves the start of an array only when the slice changes', () => {
    const starts: number[] = []
    const gl = {
      getAttribLocation: () => 1,
      bindBuffer: () => {},
      vertexAttribIPointer: (...args: number[]) => starts.push(args[4] ?? -1),
    } as unknown as WebGL2RenderingContext
    const arrays = new SliceArrays(gl)
    const [vao, other] = [{}, {}] as WebGLVertexArrayObject[] as [
      WebGLVertexArrayObject,
      WebGLVertexArrayObject,
    ]
    arrays.add(vao, {} as WebGLProgram, {} as WebGLBuffer)
    for (const first of [0, 5, 5, 0]) arrays.seek(vao, first)
    arrays.seek(other, 7)
    expect(starts).toEqual([20, 0])
  })
})
