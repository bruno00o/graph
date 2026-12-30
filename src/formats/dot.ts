import { type EdgeDraft, FileBuilder, type NodeDraft } from './builder'
import { failAt } from './errors'
import { setField } from './set-field'
import type { AttributeValue, FileAttributes, FileGraph, GraphFile, ReadOptions } from './types'
import { ownEntry, parseDecimal } from './values'

interface Token {
  readonly kind: 'id' | 'num' | 'str' | 'html' | 'kw' | 'punct'
  readonly value: string
  readonly pos: number
}

type Entry = [string, AttributeValue]

type NameToken = Token & { readonly kind: 'id' | 'num' | 'str' | 'html' }

class Defaults {
  readonly #parent: Defaults | undefined
  #own: Map<string, AttributeValue> | undefined
  #entries: Entry[] | undefined

  constructor(parent: Defaults | undefined) {
    this.#parent = parent
  }

  set(name: string, value: AttributeValue): void {
    this.#own ??= new Map()
    this.#own.set(name, value)
    this.#entries = undefined
  }

  entries(): Entry[] {
    if (this.#entries === undefined) {
      const inherited = this.#parent?.entries() ?? []
      this.#entries =
        this.#own === undefined ? inherited : [...new Map([...inherited, ...this.#own])]
    }
    return this.#entries
  }
}

interface Scope {
  readonly nodeDefaults: Defaults
  readonly edgeDefaults: Defaults
  readonly members: Set<string>
  readonly recalled: Set<string>
  readonly root: boolean
}

interface NodeRef {
  readonly name: string
  readonly pos: number
}

type Operand =
  | { readonly ref: NodeRef }
  | { readonly members: ReadonlySet<string>; readonly pos: number }

const keywords: ReadonlySet<string> = new Set([
  'graph',
  'digraph',
  'strict',
  'node',
  'edge',
  'subgraph',
])
const idStart = /[A-Za-z_\u0080-￿]/
const idChar = /[A-Za-z_0-9\u0080-￿]/
const numberText = /-?(?:\d+(?:\.\d*)?|\.\d+)/y
const maxSubgraphDepth = 256
const maxLabelLength = 2 ** 26
const singlePunct: ReadonlySet<string> = new Set(['{', '}', '[', ']', '=', ';', ',', ':', '+'])
const nodeShapes: Readonly<Record<string, 'circle' | 'square' | 'diamond' | 'triangle' | 'box'>> = {
  ellipse: 'circle',
  circle: 'circle',
  box: 'box',
  diamond: 'diamond',
  square: 'square',
  triangle: 'triangle',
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
const position =
  /^\s*(-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?)\s*,\s*(-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?)\s*(?:,[^,!]*)?(?:!\s*)?$/i

function isName(token: Token | undefined): token is NameToken {
  return (
    token !== undefined &&
    (token.kind === 'id' || token.kind === 'num' || token.kind === 'str' || token.kind === 'html')
  )
}

function htmlText(value: string): string {
  return value
    .replace(/<[^>]*>/g, '')
    .replace(/&(#\d+|#[xX][0-9a-fA-F]+|[a-zA-Z]+);/g, (all: string, name: string) => {
      if (name.charCodeAt(0) === 35) {
        const hex = name.charCodeAt(1) === 120 || name.charCodeAt(1) === 88
        const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10)
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : all
      }
      return ownEntry(entities, name) ?? all
    })
    .trim()
}

function quoted(text: string, start: number): [string, number] {
  let i = start + 1
  let value = ''
  for (;;) {
    if (i >= text.length) failAt('dot', text, start, 'unterminated string')
    const current = text.charAt(i)
    if (current === '"') return [value, i + 1]
    if (current === '\\') {
      const next = text.charAt(i + 1)
      if (next === '"') {
        value += '"'
        i += 2
        continue
      }
      if (next === '\n') {
        i += 2
        continue
      }
      if (next === '\r') {
        i += text.charAt(i + 2) === '\n' ? 3 : 2
        continue
      }
    }
    value += current
    i += 1
  }
}

function html(text: string, start: number): [string, number] {
  let depth = 1
  let i = start + 1
  while (i < text.length) {
    const current = text.charAt(i)
    if (current === '<') depth += 1
    else if (current === '>') {
      depth -= 1
      if (depth === 0) return [text.slice(start + 1, i), i + 1]
    }
    i += 1
  }
  return failAt('dot', text, start, 'unterminated HTML label')
}

function lex(text: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  let lineStart = true
  while (i < text.length) {
    const char = text.charAt(i)
    if (char === '\n') {
      lineStart = true
      i += 1
      continue
    }
    if (char === ' ' || char === '\t' || char === '\r' || char === '\f' || char === '\v') {
      i += 1
      continue
    }
    if ((char === '/' && text.charAt(i + 1) === '/') || (char === '#' && lineStart)) {
      while (i < text.length && text.charAt(i) !== '\n') i += 1
      continue
    }
    lineStart = false
    if (char === '/' && text.charAt(i + 1) === '*') {
      const end = text.indexOf('*/', i + 2)
      if (end === -1) failAt('dot', text, i, 'unterminated comment')
      i = end + 2
      continue
    }
    if (char === '"') {
      const [value, next] = quoted(text, i)
      tokens.push({ kind: 'str', value, pos: i })
      i = next
      continue
    }
    if (char === '<') {
      const [value, next] = html(text, i)
      tokens.push({ kind: 'html', value, pos: i })
      i = next
      continue
    }
    if (char === '-' && (text.charAt(i + 1) === '-' || text.charAt(i + 1) === '>')) {
      tokens.push({ kind: 'punct', value: text.slice(i, i + 2), pos: i })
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
      const lower = value.toLowerCase()
      tokens.push(
        keywords.has(lower)
          ? { kind: 'kw', value: lower, pos: start }
          : { kind: 'id', value, pos: start },
      )
      continue
    }
    numberText.lastIndex = i
    const number = numberText.exec(text)
    if (number !== null && !idChar.test(text.charAt(i + number[0].length))) {
      tokens.push({ kind: 'num', value: number[0], pos: i })
      i += number[0].length
      continue
    }
    failAt('dot', text, i, `unexpected ${JSON.stringify(char)}`)
  }
  return joinStrings(tokens, text)
}

function joinStrings(tokens: Token[], text: string): Token[] {
  const joined: Token[] = []
  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at] as Token
    if (token.kind === 'punct' && token.value === '+') {
      const before = joined[joined.length - 1]
      const after = tokens[at + 1]
      if (before?.kind !== 'str' || after?.kind !== 'str') {
        failAt('dot', text, token.pos, '"+" joins two quoted strings')
      }
      joined[joined.length - 1] = {
        kind: 'str',
        value: before.value + after.value,
        pos: before.pos,
      }
      at += 1
      continue
    }
    joined.push(token)
  }
  return joined
}

class DotReader {
  readonly #text: string
  readonly #tokens: Token[]
  readonly #builder: FileBuilder
  readonly #fields: boolean
  readonly #nodes = new Map<string, NodeDraft>()
  readonly #nodePositions = new Map<string, number>()
  readonly #graphAttributes: Record<string, AttributeValue> = {}
  readonly #strictEdges = new Map<string, EdgeDraft>()
  readonly #scopes: Scope[] = []
  readonly #subgraphs = new Map<string, Set<string>>()
  #index = 0
  #directed = true
  #strict = false
  #graphId: string | undefined
  #graphLabel: string | undefined
  #graphLabelPosition = 0
  #labelLength = 0

  constructor(text: string, options: ReadOptions) {
    this.#text = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
    this.#tokens = lex(this.#text)
    this.#builder = new FileBuilder(this.#text)
    this.#fields = options.fields ?? true
  }

  read<N extends object, E extends object>(): GraphFile<N, E> {
    if (this.#isKeyword('strict')) {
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
      this.#graphId = this.#nameOf(name)
      this.#index += 1
    }
    this.#expect('{')
    this.#block(true)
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
    if (this.#graphLabel !== undefined) {
      const names = { G: this.#graphId ?? '' }
      graph.label = this.#escapedLabel(this.#graphLabel, names, this.#graphLabelPosition)
    }
    return this.#builder.finish<N, E>(graph, { nodes: [], edges: [], graph: [] })
  }

  #peek(): Token | undefined {
    return this.#tokens[this.#index]
  }

  #isPunct(value: string): boolean {
    const token = this.#peek()
    return token !== undefined && token.kind === 'punct' && token.value === value
  }

  #isKeyword(value: string): boolean {
    const token = this.#peek()
    return token !== undefined && token.kind === 'kw' && token.value === value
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

  #nameOf(token: NameToken): string {
    if (token.kind === 'html') {
      this.#builder.unsupported('html-label', token.pos)
      return htmlText(token.value)
    }
    return token.value
  }

  #scope(): Scope {
    return this.#scopes[this.#scopes.length - 1] as Scope
  }

  #block(root: boolean): Set<string> {
    const parent = this.#scopes[this.#scopes.length - 1]
    const scope: Scope = {
      nodeDefaults: new Defaults(parent?.nodeDefaults),
      edgeDefaults: new Defaults(parent?.edgeDefaults),
      members: new Set(),
      recalled: new Set(),
      root,
    }
    this.#scopes.push(scope)
    for (;;) {
      const token = this.#peek()
      if (token === undefined) failAt('dot', this.#text, this.#text.length, 'expected "}"')
      if (token.kind === 'punct' && token.value === '}') {
        this.#index += 1
        break
      }
      if (token.kind === 'punct' && token.value === ';') {
        this.#index += 1
        continue
      }
      this.#statement()
    }
    this.#scopes.pop()
    return scope.members
  }

  #statement(): void {
    const token = this.#peek() as Token
    if (
      token.kind === 'kw' &&
      (token.value === 'graph' || token.value === 'node' || token.value === 'edge')
    ) {
      this.#index += 1
      const entries = this.#attrLists(true)
      const scope = this.#scope()
      for (const [name, value] of entries) {
        if (token.value === 'node') scope.nodeDefaults.set(name, value)
        else if (token.value === 'edge') scope.edgeDefaults.set(name, value)
        else this.#setGraphAttribute(name, value, token.pos)
      }
      return
    }
    const next = this.#tokens[this.#index + 1]
    if (isName(token) && next?.kind === 'punct' && next.value === '=') {
      this.#index += 2
      this.#setGraphAttribute(this.#nameOf(token), this.#value(), token.pos)
      return
    }
    const first = this.#operand()
    if (this.#isPunct('->') || this.#isPunct('--')) {
      this.#edges(this.#refs(first))
      return
    }
    const entries = this.#attrLists(false)
    if ('members' in first) {
      if (entries.length > 0) {
        failAt('dot', this.#text, token.pos, 'a subgraph takes no attribute list')
      }
      return
    }
    const { ref } = first
    this.#applyNode(this.#ensureNode(ref.name, ref.pos), entries, ref.pos)
  }

  #refs(operand: Operand): NodeRef[] {
    if (!('members' in operand)) return [operand.ref]
    return [...operand.members].map((name) => ({ name, pos: operand.pos }))
  }

  #operand(): Operand {
    const token = this.#peek()
    if (
      (token?.kind === 'kw' && token.value === 'subgraph') ||
      (token?.kind === 'punct' && token.value === '{')
    ) {
      return { members: this.#subgraph(), pos: token.pos }
    }
    if (!isName(token)) {
      failAt(
        'dot',
        this.#text,
        token?.pos ?? this.#text.length,
        token === undefined ? 'expected a statement' : `unexpected ${JSON.stringify(token.value)}`,
      )
    }
    this.#index += 1
    const name = this.#nameOf(token)
    this.#port()
    this.#ensureNode(name, token.pos)
    return { ref: { name, pos: token.pos } }
  }

  #subgraph(): ReadonlySet<string> {
    const start = this.#peek() as Token
    let name: string | undefined
    if (start.kind === 'kw') {
      this.#index += 1
      const id = this.#peek()
      if (isName(id)) {
        name = this.#nameOf(id)
        this.#index += 1
      }
      if (!this.#isPunct('{')) {
        return name === undefined ? new Set() : this.#recall(name, start.pos)
      }
    }
    if (this.#scopes.length > maxSubgraphDepth) {
      const message = `subgraphs nested more than ${maxSubgraphDepth} levels deep`
      failAt('dot', this.#text, start.pos, message)
    }
    this.#index += 1
    if (name?.startsWith('cluster')) this.#builder.unsupported('cluster', start.pos)
    const members = this.#block(false)
    if (name !== undefined) {
      const known = this.#subgraphs.get(name)
      if (known === undefined) this.#subgraphs.set(name, new Set(members))
      else for (const member of members) known.add(member)
    }
    return members
  }

  #recall(name: string, pos: number): ReadonlySet<string> {
    const known = this.#subgraphs.get(name)
    if (known === undefined) return new Set()
    const { recalled } = this.#scope()
    if (!recalled.has(name)) {
      for (const member of known) this.#ensureNode(member, pos)
      recalled.add(name)
    }
    return known
  }

  #port(): void {
    while (this.#isPunct(':')) {
      this.#index += 1
      const name = this.#peek()
      if (!isName(name)) {
        failAt('dot', this.#text, name?.pos ?? this.#text.length, 'expected a port name')
      }
      this.#index += 1
      this.#builder.unsupported('port', name.pos)
    }
  }

  #edges(first: NodeRef[]): void {
    const operands = [first]
    const operators: number[] = []
    for (;;) {
      const operator = this.#peek()
      if (operator?.kind !== 'punct' || (operator.value !== '->' && operator.value !== '--')) break
      if ((operator.value === '->') !== this.#directed) {
        failAt(
          'dot',
          this.#text,
          operator.pos,
          this.#directed ? 'a digraph links nodes with "->"' : 'a graph links nodes with "--"',
        )
      }
      this.#index += 1
      operators.push(operator.pos)
      operands.push(this.#refs(this.#operand()))
    }
    const entries = [...new Map(this.#attrLists(false))]
    const given = new Set<EdgeDraft>()
    for (let at = 0; at < operators.length; at += 1) {
      const pos = operators[at] as number
      for (const source of operands[at] as NodeRef[]) {
        for (const target of operands[at + 1] as NodeRef[]) {
          this.#addEdge(source.name, target.name, entries, pos, given)
        }
      }
    }
  }

  #addEdge(
    source: string,
    target: string,
    entries: Entry[],
    pos: number,
    given: Set<EdgeDraft>,
  ): void {
    if (this.#strict) {
      const key = this.#directed
        ? `${source}\u0000${target}`
        : [source, target].sort().join('\u0000')
      let draft = this.#strictEdges.get(key)
      if (draft === undefined) {
        draft = this.#newEdge(source, target, pos)
        this.#strictEdges.set(key, draft)
      } else if (given.has(draft)) return
      given.add(draft)
      this.#applyEdge(draft, entries, pos)
      return
    }
    this.#applyEdge(this.#newEdge(source, target, pos), entries, pos)
  }

  #newEdge(source: string, target: string, pos: number): EdgeDraft {
    const draft: EdgeDraft = { source, target, directed: this.#directed, attributes: {} }
    this.#applyEdge(draft, this.#scope().edgeDefaults.entries(), pos)
    this.#builder.addEdge(draft, pos)
    return draft
  }

  #ensureNode(name: string, pos: number): NodeDraft {
    for (const scope of this.#scopes) scope.members.add(name)
    let draft = this.#nodes.get(name)
    if (draft === undefined) {
      draft = { id: name, attributes: {} }
      this.#nodes.set(name, draft)
      this.#nodePositions.set(name, pos)
      this.#applyNode(draft, this.#scope().nodeDefaults.entries(), pos)
    }
    return draft
  }

  #attrLists(required: boolean): Entry[] {
    const entries: Entry[] = []
    if (required && !this.#isPunct('[')) this.#expect('[')
    while (this.#isPunct('[')) {
      this.#index += 1
      for (;;) {
        const token = this.#peek()
        if (token === undefined) failAt('dot', this.#text, this.#text.length, 'unterminated [')
        this.#index += 1
        if (token.kind === 'punct' && token.value === ']') break
        if (token.kind === 'punct' && (token.value === ',' || token.value === ';')) continue
        if (!isName(token)) failAt('dot', this.#text, token.pos, 'expected an attribute name')
        if (!this.#isPunct('=')) failAt('dot', this.#text, token.pos, 'expected "="')
        this.#index += 1
        entries.push([this.#nameOf(token), this.#value()])
      }
    }
    return entries
  }

  #value(): AttributeValue {
    const token = this.#peek()
    if (!isName(token)) {
      return failAt('dot', this.#text, token?.pos ?? this.#text.length, 'expected a value')
    }
    this.#index += 1
    if (token.kind === 'num') return Number(token.value)
    return this.#nameOf(token)
  }

  #setGraphAttribute(name: string, value: AttributeValue, pos: number): void {
    if (!this.#scope().root) return
    if (name === 'label') {
      this.#graphLabel = String(value)
      this.#graphLabelPosition = pos
    } else setField(this.#graphAttributes, name, value)
  }

  #escapedLabel(value: string, names: Readonly<Record<string, string>>, pos: number): string {
    let length = this.#labelLength + value.length
    const text = value.replace(/\\(.)/gs, (_, char: string) => {
      const read = char === 'n' || char === 'l' || char === 'r' ? '\n' : (names[char] ?? char)
      length += read.length
      if (length > maxLabelLength) {
        const message = `labels read their escapes into more than ${maxLabelLength} characters`
        failAt('dot', this.#text, pos, message)
      }
      return read
    })
    if (text !== value) this.#labelLength = length
    return text.endsWith('\n') ? text.slice(0, -1) : text
  }

  #applyNode(draft: NodeDraft, entries: Entry[], pos: number): void {
    const merged = new Map<string, AttributeValue>()
    for (const [name, value] of entries) merged.set(name, value)
    for (const [name, value] of merged) {
      if (this.#fields && this.#nodeField(draft, name, value, merged, pos)) continue
      setField(draft.attributes, name, value)
    }
  }

  #nodeField(
    draft: NodeDraft,
    name: string,
    value: AttributeValue,
    merged: Map<string, AttributeValue>,
    pos: number,
  ): boolean {
    if (name === 'label' && (typeof value === 'string' || typeof value === 'number')) {
      const names = { N: draft.id, G: this.#graphId ?? '' }
      draft.label = this.#escapedLabel(String(value), names, pos)
      return true
    }
    if (name === 'fillcolor' && typeof value === 'string' && value !== '') {
      draft.color = value
      return true
    }
    if (name === 'color' && typeof value === 'string' && value !== '' && !merged.has('fillcolor')) {
      draft.color = value
      return true
    }
    if (name === 'shape' && typeof value === 'string') {
      const shape = ownEntry(nodeShapes, value)
      if (shape !== undefined) {
        draft.shape = shape
        return true
      }
    }
    if (name === 'pos' && typeof value === 'string') {
      const point = position.exec(value)
      if (point !== null) {
        draft.x = Number(point[1])
        draft.y = -Number(point[2])
        return true
      }
    }
    return false
  }

  #applyEdge(draft: EdgeDraft, entries: Entry[], pos: number): void {
    const merged = new Map<string, AttributeValue>()
    for (const [name, value] of entries) merged.set(name, value)
    for (const [name, value] of merged) {
      if (this.#fields && this.#edgeField(draft, name, value, pos)) continue
      setField(draft.attributes, name, value)
    }
  }

  #edgeField(draft: EdgeDraft, name: string, value: AttributeValue, pos: number): boolean {
    if (name === 'label' && (typeof value === 'string' || typeof value === 'number')) {
      const operator = this.#directed ? '->' : '--'
      const names = {
        E: `${draft.source}${operator}${draft.target}`,
        T: draft.source,
        H: draft.target,
        G: this.#graphId ?? '',
      }
      draft.label = this.#escapedLabel(String(value), names, pos)
      return true
    }
    if (name === 'color' && typeof value === 'string' && value !== '') {
      draft.color = value
      return true
    }
    if (name === 'weight' || name === 'penwidth') {
      const number = typeof value === 'number' ? value : parseDecimal(String(value))
      if (number !== undefined && Number.isFinite(number)) {
        if (name === 'weight') draft.weight = number
        else draft.width = number
        return true
      }
    }
    if (name === 'style' && typeof value === 'string' && edgeDashes.has(value)) {
      draft.dash = value as 'solid' | 'dashed' | 'dotted'
      return true
    }
    return false
  }
}

/**
 * Read a Graphviz DOT file: `graph`, `digraph` and `strict` files, subgraphs (also at the ends
 * of edges), default attributes scoped to their subgraph, and edge chains. With `fields`, `pos`
 * becomes `x` and `y` (in points, `y` turned to point down), and labels read their escapes (`\n`,
 * `\l`, `\r`, `\N`, `\E`, `\T`, `\H`, `\G`). HTML-like labels keep their text without their tags,
 * and clusters their nodes without their containment, both reported as `unsupported`.
 */
export function readDot<N extends object = FileAttributes, E extends object = FileAttributes>(
  input: string,
  options: ReadOptions = {},
): GraphFile<N, E> {
  return new DotReader(input, options).read<N, E>()
}
