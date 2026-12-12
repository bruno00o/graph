import { afterEach, describe, expect, it, vi } from 'vitest'
import { canChain, cancelTurn, chaining, defer, turns } from './chain'

function browser(hidden: boolean | null): void {
  vi.stubGlobal('process', Object.create(process, { versions: { value: {} } }))
  if (hidden !== null) vi.stubGlobal('document', { hidden })
}

function later(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 20))
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('chain', () => {
  it('keeps timers in Node', () => {
    expect(canChain()).toBe(false)
    expect(chaining({ slice: 50, workers: false })).toBe(false)
    const timer = vi.spyOn(globalThis, 'setTimeout')
    const turn = defer(() => {}, chaining({ slice: 50, workers: false }))
    expect(timer).toHaveBeenCalledTimes(1)
    cancelTurn(turn)
  })

  it('chains only the work that cannot use workers', () => {
    browser(null)
    expect(canChain()).toBe(true)
    expect(chaining({ slice: 50, workers: false })).toBe(true)
    expect(chaining({ slice: 8, workers: true })).toBe(false)
    expect(chaining(undefined)).toBe(false)
  })

  it('posts messages in a worker and keeps the order of the tasks', async () => {
    browser(null)
    const timer = vi.spyOn(globalThis, 'setTimeout')
    const ran: string[] = []
    const first = turns()
    defer(() => ran.push('a'), true)
    const cancelled = defer(() => ran.push('b'), true)
    defer(() => ran.push('c'), true)
    cancelTurn(cancelled)
    expect(timer).not.toHaveBeenCalled()
    await later()
    expect(ran).toEqual(['a', 'c'])
    expect(turns() - first).toBe(2)
  })

  it('posts messages in a hidden tab and keeps timers in a visible one', async () => {
    browser(true)
    const timer = vi.spyOn(globalThis, 'setTimeout')
    let ran = 0
    defer(() => ran++, true)
    expect(timer).not.toHaveBeenCalled()
    await later()
    expect(ran).toBe(1)
    vi.stubGlobal('document', { hidden: false })
    timer.mockClear()
    cancelTurn(defer(() => ran++, true))
    expect(timer).toHaveBeenCalledTimes(1)
    await later()
    expect(ran).toBe(1)
  })

  it('keeps a timer when the caller does not ask to chain', () => {
    browser(true)
    const timer = vi.spyOn(globalThis, 'setTimeout')
    cancelTurn(defer(() => {}, false))
    expect(timer).toHaveBeenCalledTimes(1)
  })
})
