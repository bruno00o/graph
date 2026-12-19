import { afterEach, describe, expect, it, vi } from 'vitest'

type Chain = typeof import('./chain')

function browser(document: { hidden: boolean } | null): void {
  vi.stubGlobal('process', Object.create(process, { versions: { value: {} } }))
  if (document !== null) vi.stubGlobal('document', document)
}

function frames(): FrameRequestCallback[] {
  const asked: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => asked.push(callback))
  return asked
}

async function fresh(): Promise<Chain> {
  vi.resetModules()
  return import('./chain')
}

function later(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 20))
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('chain', () => {
  it('keeps timers in Node', async () => {
    const { canChain, cancelTurn, defer } = await fresh()
    expect(canChain()).toBe(false)
    const timer = vi.spyOn(globalThis, 'setTimeout')
    cancelTurn(defer(() => {}))
    expect(timer).toHaveBeenCalledTimes(1)
  })

  it('posts messages in a worker and keeps the order of the tasks', async () => {
    browser(null)
    const { canChain, cancelTurn, defer, turns } = await fresh()
    expect(canChain()).toBe(true)
    const timer = vi.spyOn(globalThis, 'setTimeout')
    const ran: string[] = []
    const first = turns()
    defer(() => ran.push('a'))
    const cancelled = defer(() => ran.push('b'))
    defer(() => ran.push('c'))
    cancelTurn(cancelled)
    expect(timer).not.toHaveBeenCalled()
    await later()
    expect(ran).toEqual(['a', 'c'])
    expect(turns() - first).toBe(2)
  })

  it('posts messages in a hidden tab', async () => {
    browser({ hidden: true })
    const asked = frames()
    const { defer } = await fresh()
    const timer = vi.spyOn(globalThis, 'setTimeout')
    let ran = 0
    defer(() => ran++)
    expect(timer).not.toHaveBeenCalled()
    expect(asked).toHaveLength(0)
    await later()
    expect(ran).toBe(1)
  })

  it('posts messages in a visible page and watches its frames', async () => {
    browser({ hidden: false })
    const asked = frames()
    const { defer } = await fresh()
    const timer = vi.spyOn(globalThis, 'setTimeout')
    let ran = 0
    defer(() => ran++)
    defer(() => ran++)
    expect(timer).not.toHaveBeenCalled()
    expect(asked).toHaveLength(1)
    await later()
    expect(ran).toBe(2)
    asked[0]?.(16)
    expect(asked).toHaveLength(1)
  })

  it('leaves a gap to a visible page whose frames are late', async () => {
    browser({ hidden: false })
    const asked = frames()
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    const { cancelTurn, defer } = await fresh()
    const timer = vi.spyOn(globalThis, 'setTimeout')
    cancelTurn(defer(() => {}))
    now.mockReturnValue(1030)
    cancelTurn(defer(() => {}))
    expect(timer).not.toHaveBeenCalled()
    now.mockReturnValue(1040)
    cancelTurn(defer(() => {}))
    expect(timer).toHaveBeenCalledTimes(1)
    expect(timer.mock.calls[0]?.[1]).toBe(4)
    now.mockReturnValue(1050)
    cancelTurn(defer(() => {}))
    expect(timer).toHaveBeenCalledTimes(1)
    asked[0]?.(2000)
    asked[1]?.(2008)
    now.mockReturnValue(1066)
    cancelTurn(defer(() => {}))
    expect(timer).toHaveBeenCalledTimes(1)
    now.mockReturnValue(1067)
    cancelTurn(defer(() => {}))
    expect(timer).toHaveBeenCalledTimes(2)
    expect(timer.mock.calls[1]?.[1]).toBe(4)
  })

  it('gives the timers of a visible page a turn now and then', async () => {
    browser({ hidden: false })
    const asked = frames()
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    const { cancelTurn, defer } = await fresh()
    const timer = vi.spyOn(globalThis, 'setTimeout')
    cancelTurn(defer(() => {}))
    for (const at of [1010, 1020, 1030, 1040, 1050]) {
      now.mockReturnValue(at)
      asked.at(-1)?.(at)
      cancelTurn(defer(() => {}))
    }
    expect(timer).not.toHaveBeenCalled()
    now.mockReturnValue(1051)
    asked.at(-1)?.(1051)
    cancelTurn(defer(() => {}))
    expect(timer).toHaveBeenCalledTimes(1)
    expect(timer.mock.calls[0]?.[1]).toBe(0)
  })

  it('keeps a timer when the caller does not ask to chain', async () => {
    browser({ hidden: true })
    const { cancelTurn, defer } = await fresh()
    const timer = vi.spyOn(globalThis, 'setTimeout')
    cancelTurn(defer(() => {}, false))
    expect(timer).toHaveBeenCalledTimes(1)
  })

  it('lets timers run during a long chain in a visible page', async () => {
    browser({ hidden: false })
    frames()
    const { defer } = await fresh()
    const ticks: number[] = []
    const start = performance.now()
    let running = true
    const tick = () => {
      ticks.push(performance.now())
      if (running) setTimeout(tick, 16)
    }
    setTimeout(tick, 16)
    await new Promise<void>((resolve) => {
      const step = () => {
        const until = performance.now() + 4
        while (performance.now() < until) {}
        if (performance.now() - start < 300) defer(step)
        else resolve()
      }
      defer(step)
    })
    running = false
    expect(ticks.length).toBeGreaterThanOrEqual(5)
  })
})
