import { describe, expect, it } from 'vitest'
import { detectFormat, FormatError, readDot } from '.'

describe('readDot', () => {
  it('reads a digraph with nodes, edges and attributes', () => {
    const file = readDot('digraph G { a [label="Alpha", color=red]; b; a -> b [weight=2]; }')
    expect(file.graph).toEqual({ directed: true, id: 'G', attributes: {} })
    expect(file.nodes).toEqual([
      { id: 'a', label: 'Alpha', color: 'red', attributes: {} },
      { id: 'b', attributes: {} },
    ])
    expect(file.edges).toEqual([
      { id: 'a->b', source: 'a', target: 'b', directed: true, weight: 2, attributes: {} },
    ])
    expect(file.schema).toEqual({ nodes: [], edges: [], graph: [] })
    expect(file.issues).toEqual([])
  })

  it('gives the attribute list of a chain to all its edges', () => {
    const file = readDot('graph { a -- b -- c [color=blue] }')
    expect(file.graph.directed).toBe(false)
    expect(file.edges).toEqual([
      { id: 'a--b', source: 'a', target: 'b', directed: false, color: 'blue', attributes: {} },
      { id: 'b--c', source: 'b', target: 'c', directed: false, color: 'blue', attributes: {} },
    ])
    expect(() => readDot('digraph { a -> b [weight=2] -> c }')).toThrow(/unexpected "->"/)
  })

  it('refuses an edge operator of the other kind of graph', () => {
    expect(() => readDot('graph { a -> b }')).toThrow(/a graph links nodes with "--"/)
    expect(() => readDot('digraph { a -- b }')).toThrow(/a digraph links nodes with "->"/)
  })

  it('links every node of a subgraph at an end of an edge', () => {
    const file = readDot('digraph { a -> { b c } [color=red]; { d e } -> subgraph s { f } }')
    expect(file.edges.map((edge) => [edge.source, edge.target, edge.color])).toEqual([
      ['a', 'b', 'red'],
      ['a', 'c', 'red'],
      ['d', 'f', undefined],
      ['e', 'f', undefined],
    ])
    expect(file.nodes.map((node) => node.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
  })

  it('reads a named subgraph again where it is named without a body', () => {
    const file = readDot('digraph { subgraph s { a; b } x -> subgraph s }')
    expect(file.edges.map((edge) => edge.id)).toEqual(['x->a', 'x->b'])
  })

  it('keeps defaults and attributes inside their subgraph', () => {
    const file = readDot(
      'digraph { label=Top; node [shape=box]; subgraph cluster_0 { label=Inner; rank=same;' +
        ' node [color=red]; edge [style=dotted]; a; a -> b } c; c -> d }',
    )
    expect(file.graph.label).toBe('Top')
    expect(file.graph.attributes).toEqual({})
    expect(file.nodes).toEqual([
      { id: 'a', shape: 'box', color: 'red', attributes: {} },
      { id: 'b', shape: 'box', color: 'red', attributes: {} },
      { id: 'c', shape: 'box', attributes: {} },
      { id: 'd', shape: 'box', attributes: {} },
    ])
    expect(file.edges.map((edge) => edge.dash)).toEqual(['dotted', undefined])
  })

  it('reads keywords in any case', () => {
    const file = readDot('Strict DiGraph { NODE [color=red]; A -> B }')
    expect(file.graph.directed).toBe(true)
    expect(file.nodes.map((node) => [node.id, node.color])).toEqual([
      ['A', 'red'],
      ['B', 'red'],
    ])
  })

  it('reads numbers of any length', () => {
    const digits = '1234567890'.repeat(20)
    const file = readDot(`graph { ${digits} [big=${digits}, small=-.${digits}] }`)
    expect(file.nodes).toEqual([
      { id: digits, attributes: { big: Number(digits), small: Number(`-.${digits}`) } },
    ])
    expect(() => readDot(`graph { a [big=${digits}x] }`)).toThrow('unexpected "1"')
  })

  it('joins quoted strings with "+"', () => {
    const file = readDot('digraph { "ab" + "cd" [label="Al" + "pha"] }')
    expect(file.nodes).toEqual([{ id: 'abcd', label: 'Alpha', attributes: {} }])
    expect(() => readDot('digraph { a [label=x + "y"] }')).toThrow(/joins two quoted strings/)
  })

  it('reads the escapes of labels', () => {
    const file = readDot(
      'digraph G { node [label="\\N"]; a; b [label="left\\lright\\r"]; a -> b [label="\\E \\T \\H \\G"] }',
    )
    expect(file.nodes.map((node) => node.label)).toEqual(['a', 'left\nright'])
    expect(file.edges[0]?.label).toBe('a->b a b G')
  })

  it('places nodes at their pos, with y pointing down', () => {
    const file = readDot('graph { a [pos="10,20!"]; b [pos="-1.5,2e1,3"]; c [pos="x"] }')
    expect(file.nodes).toEqual([
      { id: 'a', x: 10, y: -20, attributes: {} },
      { id: 'b', x: -1.5, y: -20, attributes: {} },
      { id: 'c', attributes: { pos: 'x' } },
    ])
    const raw = readDot('graph { a [pos="10,20"] }', { fields: false })
    expect(raw.nodes).toEqual([{ id: 'a', attributes: { pos: '10,20' } }])
  })

  it('applies node, edge and graph defaults from where they are declared', () => {
    const file = readDot(
      'digraph { node [color=blue]; a; node [color=green]; b; edge [style=dashed]; a -> b;' +
        ' graph [rankdir=LR]; label="The graph"; }',
    )
    expect(file.nodes).toEqual([
      { id: 'a', color: 'blue', attributes: {} },
      { id: 'b', color: 'green', attributes: {} },
    ])
    expect(file.edges).toEqual([
      { id: 'a->b', source: 'a', target: 'b', directed: true, dash: 'dashed', attributes: {} },
    ])
    expect(file.graph.label).toBe('The graph')
    expect(file.graph.attributes).toEqual({ rankdir: 'LR' })
  })

  it('reads comments, quoted strings, escapes and numbers', () => {
    const file = readDot(`
      // a line comment
      # another comment
      /* a block
         comment */
      digraph { a [text="say \\"hi\\" and\\nnext \\\\x", w=1.5, n=-2, q="3", d=4.] }
    `)
    expect(file.nodes).toEqual([
      {
        id: 'a',
        attributes: { text: 'say "hi" and\\nnext \\\\x', w: 1.5, n: -2, q: '3', d: 4 },
      },
    ])
  })

  it('maps shapes, colors and edge styles, and keeps what it cannot map', () => {
    const file = readDot(
      'digraph { a [shape=ellipse]; b [shape=hexagon]; t [shape=triangle]; c [color=red, fillcolor=blue];' +
        ' a -> b [penwidth=2.5, style=dotted]; c -> c [style="tapered"]; }',
    )
    expect(file.nodes).toEqual([
      { id: 'a', shape: 'circle', attributes: {} },
      { id: 'b', attributes: { shape: 'hexagon' } },
      { id: 't', shape: 'triangle', attributes: {} },
      { id: 'c', color: 'blue', attributes: { color: 'red' } },
    ])
    expect(file.edges).toEqual([
      {
        id: 'a->b',
        source: 'a',
        target: 'b',
        directed: true,
        width: 2.5,
        dash: 'dotted',
        attributes: {},
      },
      {
        id: 'c->c',
        source: 'c',
        target: 'c',
        directed: true,
        attributes: { style: 'tapered' },
      },
    ])
  })

  it('ignores repeated edges only in a strict graph', () => {
    const loose = readDot('digraph { a -> b; a -> b; }')
    expect(loose.edges.map((edge) => edge.id)).toEqual(['a->b', 'a->b#2'])
    const strict = readDot('strict digraph { a -> b; a -> b; b -> a; }')
    expect(strict.edges.map((edge) => edge.id)).toEqual(['a->b', 'b->a'])
    const strictUndirected = readDot('strict graph { a -- b; b -- a; }')
    expect(strictUndirected.edges.map((edge) => edge.id)).toEqual(['a--b'])
    const merged = readDot('strict digraph { a -> b [color=red]; a -> b [weight=2] }')
    expect(merged.edges).toEqual([
      {
        id: 'a->b',
        source: 'a',
        target: 'b',
        directed: true,
        color: 'red',
        weight: 2,
        attributes: {},
      },
    ])
  })

  it('merges repeated node statements and keeps the first mention order', () => {
    const file = readDot('digraph { z -> a; a [x=1]; a [x=2, y=3]; }')
    expect(file.nodes).toEqual([
      { id: 'z', attributes: {} },
      { id: 'a', attributes: { x: 2, y: 3 } },
    ])
    expect(file.issues).toEqual([])
  })

  it('reads subgraphs into the graph and reports clusters', () => {
    const file = readDot(
      'digraph { subgraph inner { a; b; a -> b; } subgraph cluster_0 { c; } subgraph ref; }',
    )
    expect(file.nodes.map((node) => node.id)).toEqual(['a', 'b', 'c'])
    expect(file.edges.map((edge) => edge.id)).toEqual(['a->b'])
    expect(file.issues).toEqual([{ type: 'unsupported', feature: 'cluster', count: 1, line: 1 }])
  })

  it('strips HTML-like labels and reports them, with the line', () => {
    const file = readDot('digraph {\n  a [label=<A <b>bold</b> &amp; &#65;>];\n}')
    expect(file.nodes).toEqual([{ id: 'a', label: 'A bold & A', attributes: {} }])
    expect(file.issues).toEqual([{ type: 'unsupported', feature: 'html-label', count: 1, line: 2 }])
  })

  it('drops ports and reports them', () => {
    const file = readDot('digraph {\n  a:p1:p2 -> b:p;\n}')
    expect(file.edges).toEqual([
      { id: 'a->b', source: 'a', target: 'b', directed: true, attributes: {} },
    ])
    expect(file.issues).toEqual([{ type: 'unsupported', feature: 'port', count: 3, line: 2 }])
  })

  it('keeps every attribute as it is with fields: false', () => {
    const file = readDot('digraph { a [label=A, color=red, shape=box] }', { fields: false })
    expect(file.nodes).toEqual([
      { id: 'a', attributes: { label: 'A', color: 'red', shape: 'box' } },
    ])
  })

  it('skips a byte order mark', () => {
    const file = readDot('﻿digraph { a }')
    expect(file.nodes).toEqual([{ id: 'a', attributes: {} }])
  })

  it('throws only a FormatError on any cut of a file', () => {
    const text =
      'strict digraph "G" { /* c */ graph [label=<<b>T</b>>]; node [shape=box];\n' +
      '# line\n  a:p:n -> { b c } -> subgraph cluster_x { d [pos="1,2!"] } [label="x" + "y"];\n' +
      '  e [label="\\N\\l"]; f = g; subgraph s { h } i -> subgraph s }'
    let others = 0
    for (let end = 0; end <= text.length; end += 1) {
      try {
        readDot(text.slice(0, end))
      } catch (error) {
        if (!(error instanceof FormatError)) others += 1
      }
    }
    expect(others).toBe(0)
    expect(readDot(text).edges.length).toBe(5)
  })

  it('throws a FormatError with a position for files it cannot read', () => {
    expect(() => readDot('graph {')).toThrow(FormatError)
    try {
      readDot('graph {\n  a [label="x\n}')
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(FormatError)
      expect((error as FormatError).format).toBe('dot')
      expect((error as FormatError).message).toContain('unterminated string')
      expect((error as FormatError).line).toBe(2)
    }
    expect(() => readDot('foo { a }')).toThrow(/expected 'graph' or 'digraph'/)
    expect(() => readDot('digraph { a = }')).toThrow(/expected a value/)
    expect(() => readDot('digraph { a } b')).toThrow(/expected the end of the file/)
    expect(() => readDot('digraph { a [label] }')).toThrow(/expected "="/)
  })
})

describe('detectFormat', () => {
  it('recognizes DOT from its head', () => {
    expect(detectFormat('digraph G {\n')).toBe('dot')
    expect(detectFormat('strict graph {\n')).toBe('dot')
    expect(detectFormat('  graph "my graph" {\n')).toBe('dot')
    expect(detectFormat('digraph{a}')).toBe('dot')
    expect(detectFormat('// made by a tool\n/* note */\n# line\ndigraph { a }')).toBe('dot')
    expect(detectFormat('DiGraph 42 {')).toBe('dot')
  })

  it('leaves other texts to CSV', () => {
    expect(detectFormat('graph\nx\n1\n')).toBe('csv')
    expect(detectFormat('digraph')).toBe('csv')
    expect(detectFormat('source,target\na,b\n')).toBe('csv')
  })
})
