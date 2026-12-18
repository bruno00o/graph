import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { type Plugin, rolldown } from 'rolldown'
import { defineConfig } from 'tsdown'

const workerQuery = '?worker&inline'
const workerPrefix = '\0inline-worker:'

function inlineWorker(): Plugin {
  return {
    name: 'inline-worker',
    resolveId(source, importer) {
      if (!source.endsWith(workerQuery) || !importer) return null
      const path = resolve(dirname(importer), source.slice(0, -workerQuery.length))
      return workerPrefix + (existsSync(path) ? path : `${path}.ts`)
    },
    async load(id) {
      if (!id.startsWith(workerPrefix)) return null
      const bundle = await rolldown({ input: id.slice(workerPrefix.length), platform: 'browser' })
      const { output } = await bundle.generate({ format: 'iife', minify: true })
      await bundle.close()
      const code = output[0].code
      return [
        `const source = ${JSON.stringify(code)}`,
        'export default function InlineWorker(options) {',
        "  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))",
        '  try {',
        '    return new Worker(url, options)',
        '  } finally {',
        '    URL.revokeObjectURL(url)',
        '  }',
        '}',
      ].join('\n')
    },
  }
}

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    react: 'src/react/index.tsx',
    db: 'src/db/index.ts',
    query: 'src/query/index.ts',
    ways: 'src/ways/index.ts',
    clusters: 'src/clusters/index.ts',
    preview: 'src/preview/index.ts',
    'preview/react': 'src/preview/react.tsx',
    analysis: 'src/analysis/index.ts',
    cypher: 'src/cypher/index.ts',
    formats: 'src/formats/index.ts',
    layouts: 'src/layouts/index.ts',
    'layouts/force': 'src/layouts/force/index.ts',
    'layouts/chains': 'src/layouts/chains/index.ts',
    devtools: 'src/devtools/index.ts',
    'devtools/react': 'src/devtools/react.tsx',
    export: 'src/export/index.ts',
    map: 'src/map/index.ts',
    'map/react': 'src/map/react.tsx',
    editor: 'src/editor/index.ts',
    'editor/react': 'src/editor/react.tsx',
    minimap: 'src/minimap/index.ts',
    legend: 'src/legend/index.ts',
    bundling: 'src/bundling/index.ts',
    routing: 'src/routing/index.ts',
    shapes: 'src/shapes/index.ts',
    tilt: 'src/tilt/index.ts',
    timeline: 'src/timeline/index.ts',
    history: 'src/history/index.ts',
    headless: 'src/headless/index.ts',
    agent: 'src/agent/index.ts',
    'agent/dev': 'src/agent/dev.ts',
    'agent/vite': 'src/agent/vite.ts',
    'agent/cli': 'src/agent/cli.ts',
  },
  format: 'esm',
  platform: 'neutral',
  target: 'es2023',
  dts: true,
  deps: { neverBundle: [/^node:/] },
  sourcemap: true,
  clean: true,
  outputOptions: { comments: { jsdoc: false } },
  plugins: [inlineWorker()],
  copy: [{ from: 'src/theme/theme.css', to: 'dist', flatten: true }],
})
