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

  it('reads an undirected graph and mixes operators in a chain', () => {
    const file = readDot('graph { a -- b -- c [color=blue] }')
    expect(file.graph.directed).toBe(false)
    expect(file.edges).toEqual([
      { id: 'a--b', source: 'a', target: 'b', directed: false, attributes: {} },
      { id: 'b--c', source: 'b', target: 'c', directed: false, color: 'blue', attributes: {} },
    ])
  })

  it('binds each attribute list to its own edge in a chain', () => {
    const file = readDot('digraph { a [x=1] -> b [weight=2] -> c [weight=3] }')
    expect(file.edges).toEqual([
      { id: 'a->b', source: 'a', target: 'b', directed: true, weight: 2, attributes: { x: 1 } },
      { id: 'b->c', source: 'b', target: 'c', directed: true, weight: 3, attributes: {} },
    ])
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
      digraph { a [text="say \\"hi\\" and\\nnext", w=1.5, n=-2, q="3", d=4.] }
    `)
    expect(file.nodes).toEqual([
      {
        id: 'a',
        attributes: { text: 'say "hi" and\nnext', w: 1.5, n: -2, q: '3', d: 4 },
      },
    ])
  })

  it('maps shapes, colors and edge styles, and keeps what it cannot map', () => {
    const file = readDot(
      'digraph { a [shape=ellipse]; b [shape=hexagon]; c [color=red, fillcolor=blue];' +
        ' a -> b [penwidth=2.5, style=dotted]; c -> c [style="tapered"]; }',
    )
    expect(file.nodes).toEqual([
      { id: 'a', shape: 'circle', attributes: {} },
      { id: 'b', attributes: { shape: 'hexagon' } },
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
  })

  it('leaves other texts to CSV', () => {
    expect(detectFormat('graph\nx\n1\n')).toBe('csv')
    expect(detectFormat('digraph')).toBe('csv')
    expect(detectFormat('source,target\na,b\n')).toBe('csv')
  })
})
