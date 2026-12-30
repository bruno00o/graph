import { describe, expect, it } from 'vitest'
import {
  detectFormat,
  FormatError,
  readCsv,
  readDot,
  readGexf,
  readGraphml,
  readJsonGraph,
  writeJsonGraph,
} from '.'

const budget = 2000

function duration(run: () => void): number {
  const start = performance.now()
  run()
  return performance.now() - start
}

function failure(run: () => void): FormatError {
  try {
    run()
  } catch (error) {
    if (error instanceof FormatError) return error
    throw error
  }
  throw new Error('expected a FormatError')
}

const spaces = (count: number) => ' '.repeat(count)

const each = (count: number, item: (index: number) => string, separator = '') =>
  Array.from({ length: count }, (_, index) => item(index)).join(separator)

describe('reading time', () => {
  it('stays short for a DOT position followed by many spaces', () => {
    expect(
      duration(() => {
        readDot(`graph { a [pos="1,1,${spaces(400)},"] }`)
        readDot(`graph { a [pos="1,1${spaces(60000)}x"] }`)
      }),
    ).toBeLessThan(budget)
  })

  it('stays short for GEXF timestamps with many spaces', () => {
    const text = `<gexf><graph><nodes><node id="a" timestamps="1${spaces(3000)}x"/></nodes></graph></gexf>`
    expect(duration(() => readGexf(text))).toBeLessThan(budget)
  })

  it('stays short for a long number that ends with a letter', () => {
    const nodes = `id,size\na,${'1'.repeat(80000)}x`
    expect(duration(() => readCsv({ nodes, edges: 'source,target\n' }))).toBeLessThan(budget)
  })

  it('stays short when detecting a DOT head with many non-breaking spaces', () => {
    expect(
      duration(() => {
        detectFormat(`graph${'\u00a0'.repeat(2500)}x`)
        detectFormat(`graph a${'\u00a0'.repeat(60000)}x`)
      }),
    ).toBeLessThan(budget)
  })

  it('stays short when detecting XML with many unclosed declarations', () => {
    const texts = [
      `<${'<!--'.repeat(16000)}`,
      '<?'.repeat(32000),
      '<!DOCTYPE'.repeat(7000),
    ] as const
    expect(
      duration(() => {
        for (let pass = 0; pass < 8; pass++) for (const text of texts) detectFormat(text)
      }),
    ).toBeLessThan(budget)
  })

  it('stays short for an XML tag with many attributes', () => {
    const attributes = Array.from({ length: 60000 }, (_, index) => `a${index}=""`).join(' ')
    expect(duration(() => readGraphml(`<graphml ${attributes}/>`))).toBeLessThan(budget)
  })

  it('stays short for many DOT subgraphs under many default attributes', () => {
    const defaults = each(8000, (index) => `a${index}=1`, ',')
    const text = `graph { node [${defaults}] edge [${defaults}] ${'{node[x=1]}'.repeat(15000)} }`
    expect(duration(() => readDot(text))).toBeLessThan(budget)
  })

  it('stays short for a strict DOT chain that repeats an edge with many attributes', () => {
    const attributes = each(6000, (index) => `a${index}=1`, ',')
    const text = `strict graph { ${'a--b--'.repeat(10000)}a [${attributes}] }`
    expect(duration(() => readDot(text))).toBeLessThan(budget)
  })

  it('stays short for a DOT subgraph named again many times', () => {
    const members = each(20000, (index) => `n${index}`, ' ')
    const text = `graph { subgraph s { ${members} } ${'subgraph s;'.repeat(10000)} }`
    expect(duration(() => readDot(text))).toBeLessThan(budget)
  })

  it('stays short for many GEXF attribute blocks', () => {
    const blocks = each(
      20000,
      (index) => `<attributes class="node"><attribute id="${index}"/></attributes>`,
    )
    expect(duration(() => readGexf(`<gexf><graph>${blocks}</graph></gexf>`))).toBeLessThan(budget)
  })

  it('stays short for many GEXF attributes and many nodes', () => {
    const attributes = each(50000, (index) => `<attribute id="${index}"/>`)
    const nodes = each(50000, (index) => `<node id="${index}"/>`)
    const text = `<gexf><graph><attributes class="node">${attributes}</attributes><nodes>${nodes}</nodes></graph></gexf>`
    expect(duration(() => readGexf(text))).toBeLessThan(budget)
  })

  it('stays short when issues point back and forth in a long file', () => {
    const nodes = '<node id="a">\n<data key="k">x</data></node>\n'.repeat(32000)
    const text = `<graphml><key id="k" for="node" attr.type="int"/><graph>\n${nodes}</graph></graphml>`
    expect(duration(() => readGraphml(text))).toBeLessThan(budget)
  })

  it('stays short for many issues on a long line', () => {
    const timestamps = 'x,'.repeat(40000)
    const text = `<gexf><graph><nodes><node id="a" timestamps="${timestamps}"/></nodes></graph></gexf>${spaces(8000000)}`
    expect(duration(() => readGexf(text))).toBeLessThan(budget)
  })

  it('stays short for a CSV table of many columns and many short rows', () => {
    const header = each(50000, (index) => `c${index}`, ',')
    const nodes = `id,${header}\n${each(50000, (index) => `${index}\n`)}`
    expect(duration(() => readCsv({ nodes, edges: 'source,target\n' }))).toBeLessThan(budget)
  })
})

describe('patterns', () => {
  it('reads DOT positions with a third coordinate and a pin mark', () => {
    for (const pos of ['1,2', ' 1 , 2 ! ', '1,2,3', '1,2 , 3 !', '1,2!', '1,2,']) {
      expect(readDot(`graph { a [pos="${pos}"] }`).nodes[0], pos).toMatchObject({ x: 1, y: -2 })
    }
    for (const pos of ['1,2 3', '1,2,3,4', '1,2!!', '1,2x']) {
      expect(readDot(`graph { a [pos="${pos}"] }`).nodes[0], pos).toEqual({
        id: 'a',
        attributes: { pos },
      })
    }
  })

  it('removes the delimiters around GEXF timestamps', () => {
    for (const list of ['1,2', ' <[1, 2]> ', '<[ 1,2 ] >', '[1,2]', '<1,2>']) {
      const file = readGexf(
        `<gexf><graph><nodes><node id="a" timestamps="${list.replace(/</g, '&lt;')}"/></nodes></graph></gexf>`,
      )
      expect(file.nodes[0]?.spells, list).toEqual([1, 2])
      expect(file.issues, list).toEqual([])
    }
  })

  it('detects DOT and XML heads around unicode spaces and declarations', () => {
    expect(detectFormat('graph\u00a0{')).toBe('dot')
    expect(detectFormat('graph \u3000name\u00a0 {')).toBe('dot')
    expect(detectFormat('graph \u00a01a {')).toBe('dot')
    expect(detectFormat('graph 1a {')).toBe('csv')
    expect(detectFormat('<?xml version="1.0"?><!-- <gexf> --><!DOCTYPE x><graphml>')).toBe(
      'graphml',
    )
    expect(detectFormat('<!-- <gexf>')).toBe('gexf')
    expect(detectFormat('<? <!-- --><graphml>')).toBe('graphml')
  })
})

const readers = {
  dot: {
    limit: 256,
    nested: (depth: number) => `graph {\n${'{'.repeat(depth)}a${'}'.repeat(depth)} }`,
    read: readDot,
  },
  graphml: {
    limit: 500,
    nested: (depth: number) =>
      `<graphml><graph>\n${'<node id="a"><graph>'.repeat(depth)}${'</graph></node>'.repeat(depth)}</graph></graphml>`,
    read: readGraphml,
  },
  gexf: {
    limit: 500,
    nested: (depth: number) =>
      `<gexf><graph><nodes>\n${'<node id="a"><nodes>'.repeat(depth)}${'</nodes></node>'.repeat(depth)}</nodes></graph></gexf>`,
    read: readGexf,
  },
  'json-graph': {
    limit: 500,
    nested: (depth: number) =>
      `{"graph":{"metadata":{"tree":${'['.repeat(depth)}${']'.repeat(depth)}}}}`,
    read: readJsonGraph,
  },
}

describe('nesting depth', () => {
  for (const [format, { limit, nested, read }] of Object.entries(readers)) {
    it(`reads ${format} nested ${limit} levels deep and refuses one more`, () => {
      expect(() => read(nested(limit))).not.toThrow()
      for (const depth of [limit + 1, 50000]) {
        const error = failure(() => read(nested(depth)))
        expect(error.format).toBe(format)
        expect(error.message).toContain(`nested more than ${limit} levels deep`)
        if (format !== 'json-graph') {
          expect(error.line).toBe(2)
          expect(error.column).toBeGreaterThan(1)
        }
      }
    })
  }

  it('names the JSON element that holds the deep metadata', () => {
    const tree = `${'{"a":'.repeat(501)}1${'}'.repeat(501)}`
    const cases = [
      [`{"graph":{"metadata":{"tree":${tree}}}}`, 'of graph 0'],
      [`{"graph":{"nodes":{"n":{"metadata":{"tree":${tree}}}}}}`, 'of node "n"'],
      [
        `{"graph":{"edges":[{"id":"e","source":"a","target":"b","metadata":{"tree":${tree}}}]}}`,
        'of edge "e"',
      ],
      [
        `{"graph":{"edges":[{"source":"a","target":"b","metadata":{"tree":${tree}}}]}}`,
        'of edge at index 0',
      ],
    ] as const
    for (const [text, place] of cases) {
      expect(failure(() => readJsonGraph(text)).message).toBe(
        `json-graph: metadata "tree" ${place} is nested more than 500 levels deep`,
      )
    }
  })

  it('leaves the writers without a depth limit', () => {
    let tree: unknown[] = []
    for (let level = 0; level < 600; level++) tree = [tree]
    expect(() => writeJsonGraph({ nodes: [{ id: 'a', tree }], edges: [] })).not.toThrow()
  })
})

describe('label size', () => {
  it.each([
    [
      'the graph name repeated',
      `graph ${'g'.repeat(1_000_000)} {\n`,
      `a [label="${'\\G'.repeat(1000)}"] }`,
    ],
    [
      'a default label with the graph name on many nodes',
      `graph ${'g'.repeat(100_000)} { node [label="to \\G"]\n`,
      `${each(3000, (index) => `n${index}`, ' ')} }`,
    ],
    [
      'an edge label with its ends repeated',
      `digraph {\n`,
      `${'a'.repeat(500_000)} -> b [label="${'\\E'.repeat(2000)}"] }`,
    ],
    ['a graph label', `graph ${'g'.repeat(1_000_000)} {\n`, `label="${'\\G'.repeat(1000)}" }`],
  ])('refuses DOT labels that grow without end: %s', (_, head, body) => {
    let error: FormatError | undefined
    expect(
      duration(() => {
        error = failure(() => readDot(head + body))
      }),
    ).toBeLessThan(budget)
    expect(error?.message).toContain('labels read their escapes into more than 67108864 characters')
    expect(error?.line).toBe(2)
  })

  it('reads a long DOT graph name in many labels', () => {
    const name = 'g'.repeat(1000)
    const nodes = each(5000, (index) => `n${index}`, ' ')
    const file = readDot(`graph ${name} { node [label="\\N of \\G"] ${nodes} }`)
    expect(file.nodes[4999]?.label).toBe(`n4999 of ${name}`)
  })
})
