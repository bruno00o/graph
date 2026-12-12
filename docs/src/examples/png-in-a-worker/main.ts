import { type GraphInstance, mountGraph } from '@bruno00o/graph'
import { overview } from './extracts'
import { messages } from './messages'
import type { Answer, ExportRequest } from './worker'
import PngWorker from './worker?worker'
import '../shared/overlays.css'
import './png-worker.css'

function isDark(): boolean {
  const { classList } = document.documentElement
  return (
    classList.contains('dark') ||
    (!classList.contains('light') && matchMedia('(prefers-color-scheme: dark)').matches)
  )
}

export function mount(container: HTMLElement): GraphInstance {
  const graph = mountGraph(container, { definition: overview(), ariaLabel: messages.graphLabel })
  const worker = new PngWorker()
  const urls: string[] = []
  let round = 0

  const panel = document.createElement('section')
  panel.className = 'example-panel png-gallery'
  const title = document.createElement('h2')
  title.textContent = messages.galleryTitle
  const list = document.createElement('ul')
  panel.append(title, list)

  const status = document.createElement('output')
  status.className = 'example-status'

  const again = document.createElement('button')
  again.type = 'button'
  again.className = 'example-button'
  again.textContent = messages.again
  const actions = document.createElement('div')
  actions.className = 'example-actions'
  actions.append(again)

  const clear = () => {
    for (const url of urls.splice(0)) URL.revokeObjectURL(url)
    list.replaceChildren()
  }

  const start = () => {
    round++
    clear()
    again.disabled = true
    status.textContent = messages.working
    worker.postMessage({ round, theme: isDark() ? 'dark' : 'light' } satisfies ExportRequest)
  }

  worker.onmessage = ({ data }: MessageEvent<Answer>) => {
    if (data.round !== round) return
    if ('png' in data) {
      const url = URL.createObjectURL(data.png)
      urls.push(url)
      const link = document.createElement('a')
      link.href = url
      link.download = `group-${data.group}.png`
      link.setAttribute('aria-label', messages.download(data.group))
      const image = document.createElement('img')
      image.src = url
      image.alt = messages.imageLabel(data.group)
      link.append(image)
      const item = document.createElement('li')
      item.append(link)
      list.append(item)
      return
    }
    again.disabled = false
    status.textContent =
      'error' in data
        ? messages.failed(data.error)
        : messages.done(list.childElementCount, data.duration)
  }

  again.addEventListener('click', start)
  container.append(panel, actions, status)
  graph.signal.addEventListener('abort', () => {
    worker.terminate()
    clear()
  })
  start()
  return graph
}
