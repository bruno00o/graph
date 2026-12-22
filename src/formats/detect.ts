import type { GraphFormat } from './types'

const dotComments = /^(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*)*/
const dotHead =
  /^(?:strict\s+)?(?:graph|digraph)(?:\s+(?:"(?:[^"\\]|\\.)*"|-?(?:\d+(?:\.\d*)?|\.\d+)|(?:(?!\s)[A-Za-z_\u0080-\uffff]|[^\S\t-\r ]\d)(?:[A-Za-z_0-9\u0080-\uffff]*(?!\s)[A-Za-z_0-9\u0080-\uffff])?))?\s*\{/i

function withoutProlog(head: string): string {
  const opening = /<!--|<\?|<!DOCTYPE/g
  const unclosed = new Set<string>()
  let result = ''
  let kept = 0
  for (let match = opening.exec(head); match !== null; match = opening.exec(head)) {
    const [open] = match
    const close = open === '<!--' ? '-->' : open === '<?' ? '?>' : '>'
    if (unclosed.has(close)) continue
    const end = head.indexOf(close, match.index + open.length)
    if (end === -1) {
      unclosed.add(close)
      continue
    }
    result += head.slice(kept, match.index)
    kept = end + close.length
    opening.lastIndex = kept
  }
  return result + head.slice(kept)
}

/**
 * Guess the format of a file from its first characters: JSON Graph Format for a JSON object,
 * GraphML or GEXF from the root element of an XML document, DOT for a text that starts, after its
 * comments, with `graph`, `digraph` or `strict` and opens with `{`, CSV otherwise. `null` for an
 * empty text or another XML document.
 */
export function detectFormat(text: string): GraphFormat | null {
  const start = text.search(/[^\s﻿]/)
  if (start === -1) return null
  const first = text.charAt(start)
  if (first === '{') return 'json-graph'
  if (first !== '<') {
    const head = text.slice(start, start + 65536)
    return dotHead.test(head.replace(dotComments, '')) ? 'dot' : 'csv'
  }
  const head = withoutProlog(text.slice(start, start + 65536))
  const root = /<(?:[\w.-]+:)?([\w.-]+)/.exec(head)
  if (root?.[1] === 'graphml') return 'graphml'
  if (root?.[1] === 'gexf') return 'gexf'
  return null
}
