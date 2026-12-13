import { exportPng } from '@bruno00o/graph/export'
import { createGraph, type TextWidth } from '@bruno00o/graph/headless'
import { force } from '@bruno00o/graph/layouts/force'
import { extract, groups } from './extracts'

export interface ExportRequest {
  readonly round: number
  readonly theme: 'light' | 'dark'
}

export type Answer =
  | { readonly round: number; readonly group: string; readonly png: Blob }
  | { readonly round: number; readonly duration: number }
  | { readonly round: number; readonly error: string }

const font = 'sans-serif'

function measure(): TextWidth {
  const context = new OffscreenCanvas(1, 1).getContext('2d')
  return (text, weight, family) => {
    if (!context) return text.length * 0.6
    context.font = `${weight} 24px ${family ?? font}`
    return context.measureText(text).width / 24
  }
}

self.addEventListener('message', async ({ data }: MessageEvent<ExportRequest>) => {
  const started = performance.now()
  const measureText = measure()
  try {
    for (const group of groups) {
      const graph = createGraph({
        definition: extract(group, force({ engine: 'cpu' })),
        theme: { base: data.theme, font },
        measureText,
      })
      await graph.settled()
      const png = await exportPng(graph, { region: 'graph', size: { width: 448, height: 336 } })
      graph.destroy()
      self.postMessage({ round: data.round, group, png } satisfies Answer)
    }
    const duration = Math.round(performance.now() - started)
    self.postMessage({ round: data.round, duration } satisfies Answer)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    self.postMessage({ round: data.round, error: reason } satisfies Answer)
  }
})
