import type { SortedResult } from 'fumadocs-core/search'
import type { StaticOptions } from 'fumadocs-core/search/client/orama-static'

interface SearchRecord {
  readonly type: string
  readonly url: string
  readonly content: string
}

type Scored = readonly [id: number, score: number, record: object]

const guideWeight = 8
const apiWeight = 4
const exampleWeight = 2

function wordsOf(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0)
}

function weightOf(url: string): number {
  if (url.startsWith('/examples/')) return exampleWeight
  return url.startsWith('/docs/api') ? apiWeight : guideWeight
}

function titleMatch(query: readonly string[], title: readonly string[]): number {
  if (query.length === 0) return 0
  if (query.every((word, index) => title[index] === word)) return 1
  const covered = query.every((word) => title.some((other) => other.startsWith(word)))
  return covered ? query.length / title.length : 0
}

function rankingOf(query: string): NonNullable<StaticOptions['search']> {
  const words = wordsOf(query)
  const scoreOf = ([, score, record]: Scored): number => {
    const { type, url, content } = record as SearchRecord
    if (type !== 'page') return score
    return score * (1 + weightOf(url) * titleMatch(words, wordsOf(content)))
  }
  return { sortBy: (a: Scored, b: Scored) => scoreOf(b) - scoreOf(a) }
}

export async function searchSite(query: string): Promise<SortedResult[]> {
  const { staticClient } = await import('fumadocs-core/search/client/orama-static')
  const from = `${import.meta.env.BASE_URL}api/search`
  return staticClient({ from, search: rankingOf(query) }).search(query)
}
