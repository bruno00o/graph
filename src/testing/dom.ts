import { vi } from 'vitest'
import type { Renderer } from '../host/renderer'

export interface FakeDom {
  flushFrames(): void
  runFrames(time: number): void
  pendingFrames(): number
  resize(width: number, height: number): void
  restore(): void
}

export function fakeRenderer(): Renderer {
  return {
    sync: () => {},
    setPalette: () => {},
    setTheme: () => {},
    render: () => -1,
    destroy: () => {},
  }
}

export function installDom(width = 800, height = 600, lateObserver = false): FakeDom {
  let frames = new Map<number, FrameRequestCallback>()
  let running = new Map<number, FrameRequestCallback>()
  let lastFrame = 0
  const observers = new Set<(width: number, height: number) => void>()
  let unreported: (() => void)[] = []
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++lastFrame, callback)
    return lastFrame
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    frames.delete(id)
    running.delete(id)
  })
  const run = (time: () => number) => {
    running = frames
    frames = new Map()
    for (const callback of running.values()) callback(time())
    const reports = unreported
    unreported = []
    for (const report of reports) report()
  }
  vi.stubGlobal(
    'ResizeObserver',
    class {
      readonly #callback: ResizeObserverCallback
      constructor(callback: ResizeObserverCallback) {
        this.#callback = callback
        observers.add((nextWidth, nextHeight) =>
          callback(
            [{ contentRect: { width: nextWidth, height: nextHeight } } as ResizeObserverEntry],
            this as unknown as ResizeObserver,
          ),
        )
      }
      observe() {
        const report = () =>
          this.#callback(
            [{ contentRect: { width, height } } as ResizeObserverEntry],
            this as unknown as ResizeObserver,
          )
        if (lateObserver) unreported.push(report)
        else report()
      }
      unobserve() {}
      disconnect() {}
    },
  )
  return {
    flushFrames() {
      for (let round = 0; round < 5 && frames.size > 0; round++) {
        run(() => performance.now() + 10_000)
      }
    },
    runFrames(time) {
      run(() => time)
    },
    pendingFrames() {
      return frames.size
    },
    resize(nextWidth, nextHeight) {
      for (const notify of observers) notify(nextWidth, nextHeight)
    },
    restore() {
      vi.unstubAllGlobals()
      document.body.innerHTML = ''
    },
  }
}

export async function settleFrames(
  graph: { settled(): Promise<void> },
  flush: () => void,
): Promise<void> {
  for (let round = 0; round < 200; round++) {
    flush()
    let done = false
    const settled = graph.settled().then(
      () => {
        done = true
      },
      () => {
        done = true
      },
    )
    await Promise.race([settled, new Promise((resolve) => setTimeout(resolve, 1))])
    if (done) break
  }
  flush()
}
