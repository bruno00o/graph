import { exportPng } from '@bruno00o/graph/export'
import { createGraph } from '@bruno00o/graph/headless'
import { font, measureText, pngOptions, sceneDefinition } from './scene'

self.onmessage = async () => {
  const started = performance.now()
  try {
    const graph = createGraph({
      definition: sceneDefinition(),
      theme: { font },
      measureText: measureText(),
    })
    await graph.settled()
    const blob = await exportPng(graph, pngOptions)
    graph.destroy()
    self.postMessage({ blob, time: performance.now() - started })
  } catch (error) {
    const { name, message } = error instanceof Error ? error : new Error(String(error))
    self.postMessage({ error: { name, message } })
  }
}
