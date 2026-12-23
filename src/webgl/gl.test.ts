import { describe, expect, it } from 'vitest'
import { createProgram, startPrograms } from './gl'

interface FakeShader {
  readonly type: string
  source: string
}

interface FakeProgram {
  readonly shaders: FakeShader[]
}

function context(options: { readonly links?: boolean; readonly lost?: boolean } = {}) {
  const calls: string[] = []
  const lost = options.lost ?? false
  const compiles = (shader: FakeShader) => !lost && !shader.source.includes('broken')
  const gl = {
    VERTEX_SHADER: 'vertex',
    FRAGMENT_SHADER: 'fragment',
    COMPILE_STATUS: 'compiled',
    LINK_STATUS: 'linked',
    INVALID_INDEX: -1,
    isContextLost: () => lost,
    createProgram: (): FakeProgram => ({ shaders: [] }),
    createShader: (type: string): FakeShader => ({ type, source: '' }),
    shaderSource: (shader: FakeShader, source: string) => {
      shader.source = source
    },
    compileShader: (shader: FakeShader) => calls.push(`compile ${shader.source}`),
    attachShader: (program: FakeProgram, shader: FakeShader) => program.shaders.push(shader),
    detachShader: (program: FakeProgram, shader: FakeShader) => {
      program.shaders.splice(program.shaders.indexOf(shader), 1)
    },
    deleteShader: (shader: FakeShader) => calls.push(`delete ${shader.source}`),
    linkProgram: () => calls.push('link'),
    getShaderParameter: (shader: FakeShader) => {
      calls.push('read')
      return compiles(shader)
    },
    getProgramParameter: (program: FakeProgram) => {
      calls.push('read')
      return options.links !== false && program.shaders.every(compiles)
    },
    getShaderInfoLog: (shader: FakeShader) => `log of ${shader.type} ${shader.source}`,
    getProgramInfoLog: () => 'log of the link',
    getUniformBlockIndex: (_: FakeProgram, name: string) => (name === 'Frame' ? 4 : -1),
    uniformBlockBinding: (_: FakeProgram, index: number, binding: number) =>
      calls.push(`bind ${index} ${binding}`),
  }
  return { gl: gl as unknown as WebGL2RenderingContext, calls }
}

describe('programs', () => {
  it('starts every compilation before it reads the state of one', () => {
    const { gl, calls } = context()
    const finish = startPrograms(
      gl,
      [
        ['a', 'b'],
        ['c', 'd'],
      ],
      { Frame: 0, States: 1 },
    )
    expect(calls).toEqual(['compile a', 'compile b', 'link', 'compile c', 'compile d', 'link'])
    calls.length = 0
    const programs = finish()
    expect(programs).toEqual([{ shaders: [] }, { shaders: [] }])
    expect(calls).toEqual([
      'read',
      'delete a',
      'delete b',
      'bind 4 0',
      'read',
      'delete c',
      'delete d',
      'bind 4 0',
    ])
  })

  it('gives the log of the shader that does not compile', () => {
    const finish = startPrograms(
      context().gl,
      [
        ['a', 'b'],
        ['c', 'broken'],
      ],
      {},
    )
    expect(finish).toThrow('graph: shader compilation failed\nlog of fragment broken')
    expect(() => createProgram(context().gl, 'broken', 'b', {})).toThrow(
      'graph: shader compilation failed\nlog of vertex broken',
    )
  })

  it('gives the log of the program when both shaders compile but do not link', () => {
    expect(() => createProgram(context({ links: false }).gl, 'a', 'b', {})).toThrow(
      'graph: program link failed\nlog of the link',
    )
  })

  it('gives a program without an error on a lost context', () => {
    expect(createProgram(context({ lost: true }).gl, 'a', 'broken', {})).toEqual({ shaders: [] })
  })
})
