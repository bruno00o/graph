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

export function installDom(width = 800, height = 600): FakeDom {
  let frames: FrameRequestCallback[] = []
  const observers = new Set<(width: number, height: number) => void>()
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
  vi.stubGlobal('cancelAnimationFrame', () => {})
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
        this.#callback(
          [{ contentRect: { width, height } } as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        )
      }
      unobserve() {}
      disconnect() {}
    },
  )
  return {
    flushFrames() {
      for (let round = 0; round < 5 && frames.length > 0; round++) {
        const pending = frames
        frames = []
        for (const callback of pending) callback(performance.now() + 10_000)
      }
    },
    runFrames(time) {
      const pending = frames
      frames = []
      for (const callback of pending) callback(time)
    },
    pendingFrames() {
      return frames.length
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
