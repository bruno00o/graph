import type { ExampleMeta } from './types'

type Searchable = Pick<ExampleMeta, 'title' | 'description' | 'keywords'>

function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

function wordsOf(query: string): string[] {
  return fold(query)
    .split(/\s+/)
    .filter((word) => word.length > 0)
}

export function matchesText(example: Searchable, query: string): boolean {
  const { title, description, keywords = [] } = example
  const text = fold([title, description, ...keywords].join(' '))
  return wordsOf(query).every((word) => text.includes(word))
}
