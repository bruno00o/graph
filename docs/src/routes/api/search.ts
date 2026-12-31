import { createFileRoute } from '@tanstack/react-router'
import { createFromSource } from 'fumadocs-core/search/server'
import { withExamples } from '../../lib/example-pages'
import { source } from '../../lib/source'

const server = createFromSource(withExamples(source), { language: 'english' })

export const Route = createFileRoute('/api/search')({
  server: {
    handlers: {
      GET: () => server.staticGET(),
    },
  },
})
