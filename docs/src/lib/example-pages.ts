import type { Folder } from 'fumadocs-core/page-tree'
import type { LoaderConfig, LoaderOutput } from 'fumadocs-core/source'
import { examplesIn } from '../examples/catalog'
import { categories } from '../examples/categories'
import type { Example } from '../examples/types'
import { messages } from '../messages'

type Page = LoaderConfig['page']

function urlOf(example: Example): string {
  return `/examples/${example.slug}`
}

function pageOf(example: Example): Page {
  const { slug, title, description, keywords = [] } = example
  const contents = keywords.length > 0 ? [{ heading: undefined, content: keywords.join(', ') }] : []
  return {
    type: undefined,
    path: `examples/${slug}`,
    slugs: ['examples', slug],
    url: urlOf(example),
    data: { title, description, structuredData: { headings: [], contents } },
  }
}

function folder(): Folder {
  return {
    type: 'folder',
    name: messages.examples.title,
    children: categories.map((category) => ({
      type: 'folder',
      name: category.title,
      children: examplesIn(category.id).map((example) => ({
        type: 'page',
        name: example.title,
        url: urlOf(example),
      })),
    })),
  }
}

export function withExamples(docs: LoaderOutput): LoaderOutput {
  const pages = categories.flatMap((category) => examplesIn(category.id).map(pageOf))
  const tree = docs.getPageTree()
  return {
    ...docs,
    getPages: () => [...docs.getPages(), ...pages],
    getPageTree: () => ({ ...tree, children: [...tree.children, folder()] }),
  }
}
