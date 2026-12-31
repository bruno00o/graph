import { createFromSource } from 'fumadocs-core/search/server'
import { loader } from 'fumadocs-core/source'
import { expect, it } from 'vitest'
import { examples } from '../examples/catalog'
import { withExamples } from './example-pages'

const structuredData = {
  headings: [],
  contents: [{ heading: undefined, content: 'Run a layout.' }],
}

const docs = loader(
  {
    files: [
      { type: 'page', path: 'layout.mdx', data: { title: 'Layouts', structuredData } },
      { type: 'meta', path: 'meta.json', data: { title: 'Docs', pages: ['layout'] } },
    ],
  },
  { baseUrl: '/docs' },
)

const server = createFromSource(withExamples(docs), { language: 'english' })

async function pagesFor(query: string): Promise<string[]> {
  const results = await server.search(query)
  return results.filter((result) => result.type === 'page').map((result) => result.url)
}

it('finds an example by a keyword that its title and description do not hold', async () => {
  expect(await pagesFor('websocket')).toEqual(['/examples/live-source'])
})

it('finds every example by its title', async () => {
  const missing: string[] = []
  for (const { slug, title } of examples) {
    if (!(await pagesFor(title)).includes(`/examples/${slug}`)) missing.push(slug)
  }
  expect(missing).toEqual([])
})

it('names the category of an example, and keeps the pages of the docs', async () => {
  const [example] = await server.search('websocket')
  expect(example?.breadcrumbs?.slice(1)).toEqual(['Examples', 'Data and scale'])
  expect(await pagesFor('Run a layout')).toContain('/docs/layout')
})
