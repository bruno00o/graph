export const textureWidth = 1024

export type ProgramSource = readonly [vertex: string, fragment: string]

interface StartedProgram {
  readonly program: WebGLProgram
  readonly shaders: readonly WebGLShader[]
}

function startProgram(gl: WebGL2RenderingContext, sources: ProgramSource): StartedProgram {
  const program = gl.createProgram()
  const types = [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER] as const
  const shaders = types.map((type, at) => {
    const shader = gl.createShader(type)
    if (!shader) throw new Error('graph: cannot create a WebGL shader')
    gl.shaderSource(shader, sources[at] ?? '')
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    return shader
  })
  gl.linkProgram(program)
  return { program, shaders }
}

function checkProgram(gl: WebGL2RenderingContext, { program, shaders }: StartedProgram): void {
  if (gl.getProgramParameter(program, gl.LINK_STATUS) || gl.isContextLost()) return
  for (const shader of shaders) {
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) continue
    throw new Error(`graph: shader compilation failed\n${gl.getShaderInfoLog(shader) ?? ''}`)
  }
  throw new Error(`graph: program link failed\n${gl.getProgramInfoLog(program) ?? ''}`)
}

export function startPrograms<const S extends readonly ProgramSource[]>(
  gl: WebGL2RenderingContext,
  sources: S,
  blocks: Readonly<Record<string, number>>,
): () => { -readonly [K in keyof S]: WebGLProgram } {
  const started = sources.map((source) => startProgram(gl, source))
  return () => {
    const programs = started.map((entry) => {
      checkProgram(gl, entry)
      const { program, shaders } = entry
      for (const shader of shaders) {
        gl.detachShader(program, shader)
        gl.deleteShader(shader)
      }
      for (const [name, binding] of Object.entries(blocks)) {
        const index = gl.getUniformBlockIndex(program, name)
        if (index !== gl.INVALID_INDEX) gl.uniformBlockBinding(program, index, binding)
      }
      return program
    })
    return programs as { -readonly [K in keyof S]: WebGLProgram }
  }
}

export function createProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
  blocks: Readonly<Record<string, number>>,
): WebGLProgram {
  return startPrograms(gl, [[vertex, fragment]], blocks)()[0]
}

export interface TextureFormat {
  readonly internal: number
  readonly format: number
  readonly type: number
  readonly components: number
}

export interface TextureFormats {
  readonly rg32f: TextureFormat
  readonly rgba32f: TextureFormat
  readonly rgba32ui: TextureFormat
  readonly r32ui: TextureFormat
  readonly rg32ui: TextureFormat
}

export function formats(gl: WebGL2RenderingContext): TextureFormats {
  return {
    rg32f: { internal: gl.RG32F, format: gl.RG, type: gl.FLOAT, components: 2 },
    rgba32f: { internal: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT, components: 4 },
    rgba32ui: {
      internal: gl.RGBA32UI,
      format: gl.RGBA_INTEGER,
      type: gl.UNSIGNED_INT,
      components: 4,
    },
    r32ui: { internal: gl.R32UI, format: gl.RED_INTEGER, type: gl.UNSIGNED_INT, components: 1 },
    rg32ui: { internal: gl.RG32UI, format: gl.RG_INTEGER, type: gl.UNSIGNED_INT, components: 2 },
  }
}

export class DataTexture<A extends Float32Array | Uint32Array | Uint8Array> {
  readonly texture: WebGLTexture
  readonly #gl: WebGL2RenderingContext
  #format: TextureFormat
  readonly #create: (length: number) => A
  readonly #maxRows: number
  #rows = 0
  data: A

  constructor(
    gl: WebGL2RenderingContext,
    format: TextureFormat,
    create: (length: number) => A,
    maxRows: number = Number.POSITIVE_INFINITY,
  ) {
    this.#gl = gl
    this.#format = format
    this.#create = create
    this.#maxRows = Math.max(1, maxRows)
    this.data = create(0)
    this.texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  get rows(): number {
    return this.#rows
  }

  get components(): number {
    return this.#format.components
  }

  reformat(format: TextureFormat): void {
    this.#format = format
    this.#rows = 0
    this.data = this.#create(0)
  }

  get capacity(): number {
    return this.#maxRows * textureWidth
  }

  reserve(capacity: number): boolean {
    const rows = Math.min(this.#maxRows, Math.max(1, Math.ceil(capacity / textureWidth)))
    if (rows <= this.#rows) return false
    const data = this.#create(rows * textureWidth * this.#format.components)
    data.set(this.data)
    this.data = data
    this.#rows = rows
    const gl = this.#gl
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      this.#format.internal,
      textureWidth,
      rows,
      0,
      this.#format.format,
      this.#format.type,
      null,
    )
    return true
  }

  upload(first: number, last: number): void {
    if (last < first || this.#rows === 0) return
    const gl = this.#gl
    const startRow = Math.floor(first / textureWidth)
    const endRow = Math.min(this.#rows - 1, Math.floor(last / textureWidth))
    if (startRow > endRow) return
    const stride = textureWidth * this.#format.components
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      startRow,
      textureWidth,
      endRow - startRow + 1,
      this.#format.format,
      this.#format.type,
      this.data.subarray(startRow * stride, (endRow + 1) * stride),
    )
  }

  destroy(): void {
    this.#gl.deleteTexture(this.texture)
  }
}

export function createBuffer(
  gl: WebGL2RenderingContext,
  data: ArrayBufferView,
  usage: number,
): WebGLBuffer {
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, data, usage)
  return buffer
}

export interface Attribute {
  readonly name: string
  readonly buffer: WebGLBuffer
  readonly size: number
  readonly type: number
  readonly integer?: boolean
  readonly normalized?: boolean
  readonly divisor: number
  readonly stride?: number
  readonly offset?: number
}

export function createVertexArray(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  attributes: readonly Attribute[],
): WebGLVertexArrayObject {
  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  for (const attribute of attributes) {
    const location = gl.getAttribLocation(program, attribute.name)
    if (location < 0) continue
    gl.bindBuffer(gl.ARRAY_BUFFER, attribute.buffer)
    gl.enableVertexAttribArray(location)
    const stride = attribute.stride ?? 0
    const offset = attribute.offset ?? 0
    if (attribute.integer) {
      gl.vertexAttribIPointer(location, attribute.size, attribute.type, stride, offset)
    } else {
      gl.vertexAttribPointer(
        location,
        attribute.size,
        attribute.type,
        attribute.normalized ?? false,
        stride,
        offset,
      )
    }
    gl.vertexAttribDivisor(location, attribute.divisor)
  }
  gl.bindVertexArray(null)
  return vao
}

export const coverVertex: string = `layout(location = 0) in vec2 cover;
void main() {
  gl_Position = vec4(cover, 0.0, 1.0);
}
`

export function createCoverArray(gl: WebGL2RenderingContext): WebGLVertexArrayObject {
  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  gl.bindVertexArray(null)
  return vao
}

export function createIndexArray(
  gl: WebGL2RenderingContext,
  count: number,
): WebGLVertexArrayObject {
  const indices = new Uint32Array(count)
  for (let index = 0; index < count; index++) indices[index] = index
  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, indices, gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 0, 0)
  gl.bindVertexArray(null)
  return vao
}
