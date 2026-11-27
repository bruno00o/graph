import { type EdgeDraft, FileBuilder, type NodeDraft } from './builder'
import { failAt } from './errors'
import type { AttributeValue, FileAttributes, FileGraph, GraphFile, ReadOptions } from './types'
import { parseDecimal, setField } from './values'

interface Token {
  readonly kind: 'id' | 'num' | 'str' | 'html' | 'kw' | 'punct'
  readonly value: string
  readonly pos: number
}

type Entry = [string, AttributeValue]

type NameToken = Token & { readonly kind: 'id' | 'num' | 'str' }

const keywords: ReadonlySet<string> = new Set([
  'graph',
  'digraph',
  'strict',
  'node',
  'edge',
  'subgraph',
])
const idStart = /[A-Za-z_\u0080-\uffff]/
const idChar = /[A-Za-z_0-9\u0080-\uffff]/
const numberText = /^-?(?:\d+\.?\d*|\.\d+)/
const singlePunct: ReadonlySet<string> = new Set(['{', '}', '[', ']', '=', ';', ',', ':', '<', '>'])
const nodeShapes: Readonly<Record<string, 'circle' | 'square' | 'diamond' | 'box'>> = {
  ellipse: 'circle',
  circle: 'circle',
  box: 'box',
  diamond: 'diamond',
  square: 'square',
}
const edgeDashes: ReadonlySet<string> = new Set(['solid', 'dashed', 'dotted'])
const entities: Readonly<Record<string, string>> = {
  nbsp: ' ',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  amp: '&',
}

function isName(token: Token | undefined): token is NameToken {
  return (
    token !== undefined && (token.kind === 'id' || token.kind === 'num' || token.kind === 'str')
  )
}

function htmlText(value: string): string {
  return value
    .replace(/<[^>]*>/g, '')
    .replace(/&(#\d+|#[xX][0-9a-fA-F]+|[a-zA-Z]+);/g, (all: string, name: string) => {
      if (name.charCodeAt(0) === 35) {
        const hex = name.charCodeAt(1) === 120 || name.charCodeAt(1) === 88
        const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10)
        return Number.isFinite(code) ? String.fromCodePoint(code) : all
      }
      return entities[name] ?? all
    })
    .trim()
}

function lex(text: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < text.length) {
    const char = text.charAt(i)
    if (char === ' ' || char === '\t' || char === '\n' || char === '\r' || char === '\f') {
      i += 1
      continue
    }
    if ((char === '/' && text.charAt(i + 1) === '/') || char === '#') {
      while (i < text.length && text.charAt(i) !== '\n') i += 1
      continue
    }
    if (char === '/' && text.charAt(i + 1) === '*') {
      const end = text.indexOf('*/', i + 2)
      if (end === -1) failAt('dot', text, i, 'unterminated comment')
      i = end + 2
      continue
    }
    if (char === '"') {
      const start = i
      i += 1
      let value = ''
      for (;;) {
        if (i >= text.length) failAt('dot', text, start, 'unterminated string')
        const current = text.charAt(i)
        if (current === '"') {
          i += 1
          break
        }
        if (current === '\\') {
          const next = text.charAt(i + 1)
          if (next === '') failAt('dot', text, start, 'unterminated string')
          if (next === 'n') value += '\n'
          else if (next !== '\n' && next !== '\r') value += next
          i += next === '\r' && text.charAt(i + 2) === '\n' ? 3 : 2
          continue
        }
        value += current
        i += 1
      }
      tokens.push({ kind: 'str', value, pos: start })
      continue
    }
    if (char === '<') {
      const start = i
      let depth = 1
      i += 1
      let value = ''
      while (i < text.length && depth > 0) {
        const current = text.charAt(i)
        if (current === '"') {
          i += 1
          while (i < text.length && text.charAt(i) !== '"') {
            value += text.charAt(i)
            i += 1
          }
          if (i < text.length) {
            value += '"'
            i += 1
          }
          continue
        }
        if (current === '<') depth += 1
        else if (current === '>') {
          depth -= 1
          if (depth === 0) {
            i += 1
            break
          }
        }
        value += current
        i += 1
      }
      if (depth > 0) failAt('dot', text, start, 'unterminated HTML label')
      tokens.push({ kind: 'html', value, pos: start })
      continue
    }
    if (char === '-' && text.charAt(i + 1) === '-') {
      tokens.push({ kind: 'punct', value: '--', pos: i })
      i += 2
      continue
    }
    if (char === '-' && text.charAt(i + 1) === '>') {
      tokens.push({ kind: 'punct', value: '->', pos: i })
      i += 2
      continue
    }
    if (singlePunct.has(char)) {
      tokens.push({ kind: 'punct', value: char, pos: i })
      i += 1
      continue
    }
    if (idStart.test(char)) {
      const start = i
      i += 1
      while (i < text.length && idChar.test(text.charAt(i))) i += 1
      const value = text.slice(start, i)
      tokens.push({ kind: keywords.has(value) ? 'kw' : 'id', value, pos: start })
      continue
    }
    const number = numberText.exec(text.slice(i))
    if (number !== null && !idChar.test(text.charAt(i + number[0].length))) {
      tokens.push({ kind: 'num', value: number[0], pos: i })
      i += number[0].length
      continue
    }
    failAt('dot', text, i, `unexpected ${JSON.stringify(char)}`)
  }
  return tokens
}

class DotReader {
  readonly #text: string
  readonly #tokens: Token[]
  readonly #builder: FileBuilder
  readonly #fields: boolean
  readonly #nodes = new Map<string, NodeDraft>()
  readonly #nodePositions = new Map<string, number>()
  readonly #graphAttributes: Record<string, AttributeValue> = {}
  readonly #nodeDefaults = new Map<string, AttributeValue>()
  readonly #edgeDefaults = new Map<string, AttributeValue>()
  readonly #edgePairs = new Set<string>()
  #index = 0
  #directed = true
  #strict = false
  #graphId: string | undefined
  #graphLabel: string | undefined

  constructor(text: string, options: ReadOptions) {
    this.#text = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
    this.#tokens = lex(this.#text)
    this.#builder = new FileBuilder(this.#text)
    this.#fields = options.fields ?? true
  }

  read<N extends object, E extends object>(): GraphFile<N, E> {
    const header = this.#peek()
    if (header?.kind === 'kw' && header.value === 'strict') {
      this.#strict = true
      this.#index += 1
    }
    const kind = this.#peek()
    if (kind?.kind !== 'kw' || (kind.value !== 'graph' && kind.value !== 'digraph')) {
      failAt('dot', this.#text, kind?.pos ?? this.#text.length, "expected 'graph' or 'digraph'")
    }
    this.#directed = kind.value === 'digraph'
    this.#index += 1
    const name = this.#peek()
    if (isName(name)) {
      this.#graphId = name.value
      this.#index += 1
    }
    this.#expect('{')
    this.#statements()
    this.#expect('}')
    const rest = this.#peek()
    if (rest !== undefined) failAt('dot', this.#text, rest.pos, 'expected the end of the file')
    for (const [id, draft] of this.#nodes) {
      this.#builder.addNode(draft, this.#nodePositions.get(id))
    }
    const graph: { -readonly [K in keyof FileGraph]: FileGraph[K] } = {
      directed: this.#directed,
      attributes: this.#graphAttributes,
    }
    if (this.#graphId !== undefined) graph.id = this.#graphId
    if (this.#graphLabel !== undefined) graph.label = this.#graphLabel
    return this.#builder.finish<N, E>(graph, { nodes: [], edges: [], graph: [] })
  }

  #peek(): Token | undefined {
    return this.#tokens[this.#index]
  }

  #isPunct(value: string): boolean {
    const token = this.#peek()
    return token !== undefined && token.kind === 'punct' && token.value === value
  }

  #expect(value: string): void {
    if (!this.#isPunct(value)) {
      const token = this.#peek()
      failAt(
        'dot',
        this.#text,
        token?.pos ?? this.#text.length,
        `expected ${JSON.stringify(value)}`,
      )
    }
    this.#index += 1
  }

  #statements(): void {
    for (;;) {
      const token = this.#peek()
      if (token === undefined || (token.kind === 'punct' && token.value === '}')) return
      if (token.kind === 'punct' && (token.value === ';' || token.value === ',')) {
        this.#index += 1
        continue
      }
      this.#statement()
    }
  }

  #statement(): void {
    const token = this.#tokens[this.#index] as Token
    this.#index += 1
    if (token.kind === 'kw') {
      if (token.value === 'graph' || token.value === 'node' || token.value === 'edge') {
        const entries = this.#attrList()
        if (token.value === 'node') {
          for (const [name, value] of entries) this.#nodeDefaults.set(name, value)
        } else if (token.value === 'edge') {
          for (const [name, value] of entries) this.#edgeDefaults.set(name, value)
        } else {
          for (const [name, value] of entries) this.#setGraphAttribute(name, value)
        }
        return
      }
      if (token.value === 'subgraph') {
        this.#subgraph(token.pos)
        return
      }
    }
    if (!isName(token)) {
      failAt('dot', this.#text, token.pos, `unexpected ${JSON.stringify(token.value)}`)
    }
    const ref = this.#nodeRef(token)
    if (this.#isPunct('=')) {
      this.#index += 1
      if (ref.port) failAt('dot', this.#text, token.pos, 'a graph attribute name has no port')
      this.#setGraphAttribute(ref.name, this.#value())
      return
    }
    const entries = this.#attrList()
    if (this.#isPunct('->') || this.#isPunct('--')) {
      this.#edgeChain(ref, entries)
      return
    }
    this.#applyNode(this.#ensureNode(ref.name, token.pos), entries)
  }

  #subgraph(pos: number): void {
    const name = this.#peek()
    let label: string | undefined
    if (isName(name)) {
      label = name.value
      this.#index += 1
    }
    if (this.#isPunct('{')) {
      this.#index += 1
      this.#statements()
      this.#expect('}')
    }
    if (label !== undefined && label.startsWith('cluster')) {
      this.#builder.unsupported('cluster', pos)
    }
  }

  #nodeRef(first: Token): { name: string; port: boolean } {
    let port = false
    while (this.#isPunct(':')) {
      this.#index += 1
      const name = this.#peek()
      if (!isName(name)) {
        failAt('dot', this.#text, name?.pos ?? this.#text.length, 'expected a port name')
      }
      this.#index += 1
      port = true
      this.#builder.unsupported('port', name.pos)
    }
    return { name: first.value, port }
  }

  #edgeChain(first: { name: string; port: boolean }, firstAttrs: Entry[]): void {
    let previous = first
    let pending = firstAttrs
    for (;;) {
      const operator = this.#peek()
      if (operator?.kind !== 'punct' || (operator.value !== '->' && operator.value !== '--')) {
        return
      }
      this.#index += 1
      const target = this.#peek()
      if (!isName(target)) {
        failAt('dot', this.#text, target?.pos ?? this.#text.length, 'expected a node name')
      }
      this.#index += 1
      const ref = this.#nodeRef(target)
      const draft = this.#addEdge(previous, ref, operator.value === '->', operator.pos)
      if (draft !== undefined) this.#applyEdge(draft, pending)
      pending = this.#attrList()
      if (draft !== undefined) this.#applyEdge(draft, pending)
      previous = ref
      pending = []
    }
  }

  #addEdge(
    source: { name: string },
    target: { name: string },
    directed: boolean,
    pos: number,
  ): EdgeDraft | undefined {
    this.#ensureNode(source.name, pos)
    this.#ensureNode(target.name, pos)
    if (this.#strict) {
      const key = directed
        ? `${source.name}\u0000${target.name}`
        : [source.name, target.name].sort().join('\u0000')
      if (this.#edgePairs.has(key)) return undefined
      this.#edgePairs.add(key)
    }
    const draft: EdgeDraft = { source: source.name, target: target.name, directed, attributes: {} }
    this.#applyEdge(draft, [...this.#edgeDefaults])
    this.#builder.addEdge(draft, pos)
    return draft
  }

  #ensureNode(name: string, pos: number): NodeDraft {
    let draft = this.#nodes.get(name)
    if (draft === undefined) {
      draft = { id: name, attributes: {} }
      this.#nodes.set(name, draft)
      this.#nodePositions.set(name, pos)
      this.#applyNode(draft, [...this.#nodeDefaults])
    }
    return draft
  }

  #attrList(): Entry[] {
    const entries: Entry[] = []
    if (!this.#isPunct('[')) return entries
    this.#index += 1
    for (;;) {
      const token = this.#peek()
      if (token === undefined) failAt('dot', this.#text, this.#text.length, 'unterminated [')
      this.#index += 1
      if (token.kind === 'punct' && token.value === ']') return entries
      if (token.kind === 'punct' && token.value === ',') continue
      if (!isName(token)) failAt('dot', this.#text, token.pos, 'expected an attribute name')
      if (!this.#isPunct('=')) failAt('dot', this.#text, token.pos, 'expected "="')
      this.#index += 1
      entries.push([token.value, this.#value()])
    }
  }

  #value(): AttributeValue {
    const token = this.#peek()
    if (token === undefined) failAt('dot', this.#text, this.#text.length, 'expected a value')
    this.#index += 1
    if (token.kind === 'num') return Number(token.value)
    if (token.kind === 'html') {
      this.#builder.unsupported('html-label', token.pos)
      return htmlText(token.value)
    }
    if (token.kind === 'id' || token.kind === 'str') return token.value
    return failAt('dot', this.#text, token.pos, 'expected a value')
  }

  #setGraphAttribute(name: string, value: AttributeValue): void {
    if (name === 'label') this.#graphLabel = String(value)
    else setField(this.#graphAttributes, name, value)
  }

  #applyNode(draft: NodeDraft, entries: Entry[]): void {
    const merged = new Map<string, AttributeValue>()
    for (const [name, value] of entries) merged.set(name, value)
    for (const [name, value] of merged) {
      if (this.#fields) {
        if (name === 'label' && (typeof value === 'string' || typeof value === 'number')) {
          draft.label = String(value)
          continue
        }
        if (name === 'fillcolor' && typeof value === 'string' && value !== '') {
          draft.color = value
          continue
        }
        if (
          name === 'color' &&
          typeof value === 'string' &&
          value !== '' &&
          !merged.has('fillcolor')
        ) {
          draft.color = value
          continue
        }
        if (name === 'shape' && typeof value === 'string') {
          const shape = nodeShapes[value]
          if (shape !== undefined) {
            draft.shape = shape
            continue
          }
        }
      }
      setField(draft.attributes, name, value)
    }
  }

  #applyEdge(draft: EdgeDraft, entries: Entry[]): void {
    const merged = new Map<string, AttributeValue>()
    for (const [name, value] of entries) merged.set(name, value)
    for (const [name, value] of merged) {
      if (this.#fields) {
        if (name === 'label' && (typeof value === 'string' || typeof value === 'number')) {
          draft.label = String(value)
          continue
        }
        if (name === 'color' && typeof value === 'string' && value !== '') {
          draft.color = value
          continue
        }
        if (name === 'weight' || name === 'penwidth') {
          const number = typeof value === 'number' ? value : parseDecimal(String(value))
          if (number !== undefined && Number.isFinite(number)) {
            if (name === 'weight') draft.weight = number
            else draft.width = number
            continue
          }
        }
        if (name === 'style' && typeof value === 'string' && edgeDashes.has(value)) {
          draft.dash = value as 'solid' | 'dashed' | 'dotted'
          continue
        }
      }
      setField(draft.attributes, name, value)
    }
  }
}

/**
 * Read a Graphviz DOT file: `graph`, `digraph` and `strict` files, subgraphs, default attributes
 * and edge chains. HTML-like labels keep their text without their tags, and clusters their nodes
 * without their containment, both reported as `unsupported`.
 */
export function readDot<N extends object = FileAttributes, E extends object = FileAttributes>(
  input: string,
  options: ReadOptions = {},
): GraphFile<N, E> {
  return new DotReader(input, options).read<N, E>()
}
