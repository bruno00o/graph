import { describe, expect, it } from 'vitest'
import {
  FormatError,
  readCsv,
  readDot,
  readGexf,
  readGraphml,
  readJsonGraph,
  writeCsv,
  writeGexf,
  writeGraphml,
  writeJsonGraph,
} from '.'

const names = ['constructor', 'toString', '__proto__']

describe('a file value named like a member of every object', () => {
  for (const name of names) {
    it(`is an unknown XML entity: ${name}`, () => {
      for (const [root, read] of [
        ['graphml', readGraphml],
        ['gexf', readGexf],
      ] as const) {
        expect(() => read(`<${root} a="&${name};"/>`)).toThrow(FormatError)
        expect(() => read(`<${root} a="&${name};"/>`)).toThrow(`unknown entity &${name};`)
      }
    })

    it(`is an unknown GraphML type, read as text: ${name}`, () => {
      const file = readGraphml(
        `<graphml><key id="k" for="node" attr.name="v" attr.type="${name}"/><graph><node id="a"><data key="k">1</data></node></graph></graphml>`,
      )
      expect(file.schema.nodes).toEqual([{ name: 'v', type: 'string' }])
      expect(file.nodes[0]?.attributes).toEqual({ v: '1' })
      expect(file.issues).toEqual([])
    })

    it(`is an unknown GEXF type, read as text: ${name}`, () => {
      const file = readGexf(
        `<gexf><graph><attributes class="node"><attribute id="0" title="v" type="${name}"><default>1</default></attribute></attributes><nodes><node id="a"/></nodes></graph></gexf>`,
      )
      expect(file.schema.nodes).toEqual([{ name: 'v', type: 'string', default: '1' }])
      expect(file.nodes[0]?.attributes).toEqual({ v: '1' })
      expect(file.issues).toEqual([])
    })

    it(`is an unsupported GEXF node shape: ${name}`, () => {
      const file = readGexf(
        `<gexf><graph><nodes><node id="a"><shape value="${name}"/></node></nodes></graph></gexf>`,
      )
      expect(file.nodes[0]).toEqual({ id: 'a', attributes: {} })
      expect(file.issues).toMatchObject([{ type: 'unsupported', feature: 'node-shape' }])
    })

    it(`is an ordinary DOT shape: ${name}`, () => {
      const node = readDot(`graph { a [shape=${name}] }`).nodes[0]
      expect(node?.shape).toBeUndefined()
      expect(Object.entries(node?.attributes ?? {})).toEqual([['shape', name]])
    })

    it(`is an ordinary CSV column when types are given: ${name}`, () => {
      const file = readCsv(
        { nodes: `id,${name}\na,x\n`, edges: `source,target,${name}\na,a,x\n` },
        { types: { nodes: {}, edges: {} } },
      )
      for (const element of [file.nodes[0], file.edges[0]]) {
        expect(Object.entries(element?.attributes ?? {})).toEqual([[name, 'x']])
      }
      expect(file.issues).toEqual([])
    })
  }

  it('is kept as written among the entities of a DOT HTML label', () => {
    const label = '&constructor; &toString; &amp;'
    expect(readDot(`graph { a [label=<${label}>] }`).nodes[0]?.label).toBe(
      '&constructor; &toString; &',
    )
  })
})

describe('an attribute named like a member of every object', () => {
  const written = [
    ['graphml', writeGraphml, readGraphml],
    ['gexf', writeGexf, readGexf],
  ] as const

  for (const name of names) {
    for (const [format, write, read] of written) {
      it(`is written in ${format} with the type of its values: ${name}`, () => {
        const attributes = Object.fromEntries([[name, 1]])
        const file = read(
          write({
            graph: { attributes },
            nodes: [{ id: 'a', attributes }],
            edges: [{ source: 'a', target: 'a', attributes }],
          }),
        )
        const declaration = { name, type: 'integer' }
        expect(file.schema.nodes).toEqual([declaration])
        expect(file.schema.edges).toEqual([declaration])
        for (const element of [file.nodes[0], file.edges[0]]) {
          expect(Object.entries(element?.attributes ?? {})).toEqual([[name, 1]])
        }
        if (format === 'graphml') {
          expect(Object.entries(file.graph.attributes)).toEqual([[name, 1]])
        }
      })

      it(`takes the type given for it in ${format}: ${name}`, () => {
        const types = Object.fromEntries([[name, 'string' as const]])
        const file = read(
          write(
            { nodes: [{ id: 'a', attributes: Object.fromEntries([[name, 1]]) }] },
            { nodes: { types } },
          ),
        )
        expect(file.schema.nodes).toEqual([{ name, type: 'string' }])
      })
    }

    it(`is left out of the items that lack it when listed by name: ${name}`, () => {
      const input = { nodes: [{ id: 'a' }], edges: [{ source: 'a', target: 'a' }] }
      const options = { nodes: { attributes: [name] }, edges: { attributes: [name] } }
      const json = readJsonGraph(writeJsonGraph(input, options))
      expect(json.nodes[0]).toEqual({ id: 'a', attributes: {} })
      expect(json.edges[0]?.attributes).toEqual({})
      expect(writeCsv(input, options).nodes).toBe('id\r\na\r\n')
    })
  }
})
