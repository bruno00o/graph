import { mountGraph } from '@bruno00o/graph'
import { exportPng } from '@bruno00o/graph/export'
import { createGraph } from '@bruno00o/graph/headless'
import { messages } from '../shared/messages'
import { createPage, status } from '../shared/page'
import { font, measureText, pngOptions, sceneDefinition } from './scene'
import PngWorker from './worker?worker'

interface Outcome {
  readonly blob?: Blob
  readonly time?: number
  readonly error?: { readonly name: string; readonly message: string }
}

interface Compared {
  readonly where: 'main' | 'worker'
  readonly pixels?: number
  readonly time?: number
  readonly error?: { readonly name: string; readonly message: string }
}

declare global {
  interface Window {
    __png?: { readonly done: boolean; readonly results: readonly Compared[] }
  }
}

const { main } = createPage(messages.headlessPng)
const element = document.createElement('div')
element.className = 'png-graph'
const results = document.createElement('div')
results.className = 'png-results'
const pending = status()
pending.textContent = messages.headlessPngPending
results.append(pending)
main.append(element, results)

const graph = mountGraph(element, {
  definition: sceneDefinition(),
  ariaLabel: messages.headlessPng,
})

async function pixelsOf(
  blob: Blob,
): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  const bitmap = await createImageBitmap(blob)
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('no 2d context')
  context.drawImage(bitmap, 0, 0)
  return {
    width: bitmap.width,
    height: bitmap.height,
    data: context.getImageData(0, 0, bitmap.width, bitmap.height).data,
  }
}

async function difference(a: Blob, b: Blob): Promise<number> {
  const first = await pixelsOf(a)
  const second = await pixelsOf(b)
  if (first.width !== second.width || first.height !== second.height)
    return Number.POSITIVE_INFINITY
  let count = 0
  for (let at = 0; at < first.data.length; at += 4) {
    if (
      first.data[at] !== second.data[at] ||
      first.data[at + 1] !== second.data[at + 1] ||
      first.data[at + 2] !== second.data[at + 2] ||
      first.data[at + 3] !== second.data[at + 3]
    ) {
      count++
    }
  }
  return count
}

async function onMain(): Promise<Outcome> {
  const started = performance.now()
  try {
    const script = createGraph({
      definition: sceneDefinition(),
      theme: { font },
      measureText: measureText(),
    })
    await script.settled()
    const blob = await exportPng(script, pngOptions)
    script.destroy()
    return { blob, time: performance.now() - started }
  } catch (error) {
    const { name, message } = error instanceof Error ? error : new Error(String(error))
    return { error: { name, message } }
  }
}

function inWorker(): Promise<Outcome> {
  const worker = new PngWorker()
  return new Promise((resolve) => {
    worker.onmessage = (event: MessageEvent<Outcome>) => {
      worker.terminate()
      resolve(event.data)
    }
    worker.onerror = (event) => {
      worker.terminate()
      resolve({ error: { name: 'Error', message: event.message } })
    }
    worker.postMessage(null)
  })
}

async function compare(
  reference: Blob,
  where: Compared['where'],
  outcome: Outcome,
): Promise<Compared> {
  if (!outcome.blob)
    return { where, error: outcome.error ?? { name: 'Error', message: 'no image' } }
  return { where, pixels: await difference(reference, outcome.blob), time: outcome.time ?? 0 }
}

function show(compared: Compared): void {
  const line = status()
  const where = compared.where === 'main' ? messages.headlessPngMain : messages.headlessPngWorker
  line.textContent = compared.error
    ? messages.headlessPngFailed(where, `${compared.error.name}: ${compared.error.message}`)
    : messages.headlessPngResult(where, compared.pixels ?? 0, compared.time ?? 0)
  results.append(line)
}

await graph.settled()
const reference = await exportPng(graph, pngOptions)
const compared = [
  await compare(reference, 'main', await onMain()),
  await compare(reference, 'worker', await inWorker()),
]
pending.remove()
for (const item of compared) show(item)
window.__png = { done: true, results: compared }
