export interface Slices {
  first(slot: number): number
  count(slot: number): number
}

export class MarkSlices implements Slices {
  readonly #starts: number[] = []
  readonly #sizes: number[] = []

  first(slot: number): number {
    return this.#starts[slot] ?? 0
  }

  count(slot: number): number {
    return this.#sizes[slot] ?? 0
  }

  sort(list: Uint32Array, slotOf: (entry: number) => number): Uint32Array {
    const starts = this.#starts
    const sizes = this.#sizes
    starts.length = 0
    sizes.length = 0
    for (const entry of list) {
      const slot = slotOf(entry)
      while (sizes.length <= slot) sizes.push(0)
      sizes[slot] = (sizes[slot] ?? 0) + 1
    }
    let at = 0
    for (const size of sizes) {
      starts.push(at)
      at += size
    }
    if (sizes.includes(list.length)) return list
    const next = starts.slice()
    const sorted = new Uint32Array(list.length)
    for (const entry of list) {
      const slot = slotOf(entry)
      const to = next[slot] ?? 0
      sorted[to] = entry
      next[slot] = to + 1
    }
    return sorted
  }
}

interface SliceArray {
  readonly indices: WebGLBuffer
  readonly location: number
  first: number
}

export class SliceArrays {
  readonly #gl: WebGL2RenderingContext
  readonly #arrays = new Map<WebGLVertexArrayObject, SliceArray>()

  constructor(gl: WebGL2RenderingContext) {
    this.#gl = gl
  }

  add(
    vao: WebGLVertexArrayObject,
    program: WebGLProgram,
    indices: WebGLBuffer,
  ): WebGLVertexArrayObject {
    const location = this.#gl.getAttribLocation(program, 'instance')
    this.#arrays.set(vao, { indices, location, first: 0 })
    return vao
  }

  seek(vao: WebGLVertexArrayObject, first: number): void {
    const array = this.#arrays.get(vao)
    if (!array || array.first === first) return
    array.first = first
    const gl = this.#gl
    gl.bindBuffer(gl.ARRAY_BUFFER, array.indices)
    gl.vertexAttribIPointer(array.location, 1, gl.UNSIGNED_INT, 0, first * 4)
  }
}
