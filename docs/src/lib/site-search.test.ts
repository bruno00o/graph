import { staticClient } from 'fumadocs-core/search/client/orama-static'
import { createFromSource } from 'fumadocs-core/search/server'
import { loader } from 'fumadocs-core/source'
import { beforeAll, expect, it, vi } from 'vitest'
import { withExamples } from './example-pages'
import { searchSite } from './site-search'

function page(path: string, title: string, ...contents: string[]) {
  const structuredData = {
    headings: [],
    contents: contents.map((content) => ({ heading: undefined, content })),
  }
  return { type: 'page' as const, path, data: { title, structuredData } }
}

const docs = loader(
  {
    files: [
      page('versioning.mdx', 'Versioning', 'Layout, layout and layout: a layout runs a layout.'),
      page('layout.mdx', 'Layouts', 'Place nodes with forces, in layers or on a grid.'),
      page('api/layouts.mdx', 'layouts', 'A layout for each need.'),
      page('zoom.mdx', 'Zoom and level of detail', 'Show more as people come closer.'),
      page('api/zoom-clusters.mdx', 'zoomClusters', 'Zoom, zoom and zoom to open the groups.'),
    ],
  },
  { baseUrl: '/docs' },
)

const server = createFromSource(withExamples(docs), { language: 'english' })

function pagesOf(results: readonly { readonly type: string; readonly url: string }[]): string[] {
  return results.filter((result) => result.type === 'page').map((result) => result.url)
}

beforeAll(() => {
  vi.stubGlobal('fetch', () => server.staticGET())
})

it.each([
  ['layout', '/docs/layout'],
  ['Layouts', '/docs/layout'],
  ['zoom', '/docs/zoom'],
  ['zoomClusters', '/docs/api/zoom-clusters'],
  ['org chart', '/examples/tree-and-mind-map'],
])('puts first the page named by the words typed: %s', async (query, url) => {
  expect(pagesOf(await searchSite(query))[0]).toBe(url)
})

it('leaves the order of the engine when no title holds every word', async () => {
  const query = 'run a layout to open the groups'
  const engine = await staticClient({ from: '/engine' }).search(query)
  expect(pagesOf(await searchSite(query))).toEqual(pagesOf(engine))
})
