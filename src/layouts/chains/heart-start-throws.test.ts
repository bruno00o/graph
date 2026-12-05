import { describe, expect, it } from 'vitest'
import type { Key, Layout, LayoutGraph, LayoutListener } from '../../types'
import { chains } from './index'

function graphOf(keys: readonly Key[], edges: readonly number[]): LayoutGraph {
  const count = keys.length
  return {
    capacity: count,
    alive: new Uint8Array(count).fill(1),
    movable: new Uint8Array(count).fill(1),
    xy: Float32Array.from(Array.from({ length: count * 2 }, (_, at) => at)),
    radius: new Float32Array(count).fill(5),
    edges: Uint32Array.from(edges),
    keys: [...keys],
    datum: () => undefined,
  }
}

const boom: Layout = {
  name: 'boom',
  options: {},
  start: () => {
    throw new Error('boom')
  },
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

describe('chains with a heart layout that throws at start', () => {
  it('fails the run through the listener instead of leaking the error', async () => {
    const graph = graphOf(['e1', 'e2', 'e3', 'x'], [0, 1, 1, 2, 2, 0, 0, 3])
    const outcomes: string[] = []
    const listener: LayoutListener = {
      progress: () => {},
      end: () => {
        outcomes.push('end')
      },
      fail: () => {
        outcomes.push('fail')
      },
    }
    const uncaught: unknown[] = []
    const swallow = (error: unknown): void => {
      uncaught.push(error)
    }
    process.on('uncaughtException', swallow)
    try {
      chains({ exits: ['e1', 'e2', 'e3'], heart: boom }).start(graph, listener)
      await wait(30)
    } finally {
      process.off('uncaughtException', swallow)
    }
    expect(outcomes).toEqual(['fail'])
    expect(uncaught).toEqual([])
  })
})
