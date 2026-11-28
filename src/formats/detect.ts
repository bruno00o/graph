import type { GraphFormat } from './types'

const prolog = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>/g
const dotComments = /^(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*)*/
const dotHead =
  /^(?:strict\s+)?(?:graph|digraph)(?:\s+(?:"(?:[^"\\]|\\.)*"|[A-Za-z_\u0080-\uffff][A-Za-z_0-9\u0080-\uffff]*|-?(?:\d+(?:\.\d*)?|\.\d+)))?\s*\{/i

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
  const head = text.slice(start, start + 65536).replace(prolog, '')
  const root = /<(?:[\w.-]+:)?([\w.-]+)/.exec(head)
  if (root?.[1] === 'graphml') return 'graphml'
  if (root?.[1] === 'gexf') return 'gexf'
  return null
}
