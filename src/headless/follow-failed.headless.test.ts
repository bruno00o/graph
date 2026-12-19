import { expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { createGraph } from '.'

vi.mock('../host/follow', () => {
  throw new Error('chunk unavailable')
})

it('settles when the follow pass cannot load', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const graph = createGraph({
    definition: defineGraph({
      marks: [
        edges([{ id: 'c', from: 'a', to: 'b' }], { source: 'from', target: 'to' }),
        edges([{ id: 'f', from: 'a', to: 'b', over: ['c'] }], {
          source: 'from',
          target: 'to',
          follow: 'over',
        }),
        nodes([{ id: 'a' }, { id: 'b' }], { x: () => 0, y: () => 0 }),
      ],
    }),
  })
  await expect(graph.settled()).resolves.toBeUndefined()
  graph.destroy()
})
