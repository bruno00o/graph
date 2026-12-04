import { describe, expect, it, vi } from 'vitest'
import { createGraphModel } from '../core/graph-model'
import { StateBuffers } from '../core/state-buffers'
import { edges, nodes } from '../marks'
import { StateRegistry } from './state-registry'

function setup(keys: readonly string[]) {
  const model = createGraphModel()
  model.setMarks([
    nodes(keys.map((id) => ({ id }))),
    edges([{ id: 'ab', source: 'a', target: 'b' }], { source: 'source', target: 'target' }),
  ])
  const changes = model.flush()
  const buffers = new StateBuffers()
  const registry = new StateRegistry(model, buffers)
  registry.define(['muted', 'pinned'])
  registry.apply(changes)
  return { model, buffers, registry }
}

describe('StateRegistry', () => {
  it('assigns built-in bits first, then free states in order', () => {
    const { registry } = setup(['a'])
    expect(registry.names).toEqual(['selected', 'hovered', 'focused', 'muted', 'pinned'])
    expect(registry.bit('pinned')).toBe(4)
  })

  it('writes one bit per state into the element mask', () => {
    const { model, buffers, registry } = setup(['a', 'b'])
    registry.set('selected', { nodes: ['a'] })
    registry.add('pinned', { nodes: ['a', 'missing'], edges: ['ab'] })
    const a = model.node('a')?.index ?? -1
    const ab = model.edge('ab')?.index ?? -1
    expect(buffers.nodeMask[a]).toBe(0b10001)
    expect(buffers.edgeMask[ab]).toBe(0b10000)
    registry.remove('pinned', { nodes: ['a'] })
    expect(buffers.nodeMask[a]).toBe(0b1)
  })

  it('lists selected and hovered elements for the overlay pass', () => {
    const { model, buffers, registry } = setup(['a', 'b'])
    registry.set('selected', { nodes: ['a'], edges: ['ab'] })
    registry.set('hovered', { nodes: ['b'] })
    registry.takeHighlighted()
    expect(buffers.highlightedNodes).toEqual([model.node('a')?.index, model.node('b')?.index])
    expect(buffers.highlightedEdges).toEqual([model.edge('ab')?.index])
    const version = buffers.highlightVersion
    registry.set('muted', { nodes: ['a'] })
    registry.takeHighlighted()
    expect(buffers.highlightVersion).toBe(version)
  })

  it('lists the members of raised free states, and follows a change of raise', () => {
    const { model, buffers, registry } = setup(['a', 'b', 'c'])
    const index = (key: string) => model.node(key)?.index ?? -1
    registry.set('pinned', { nodes: ['c', 'a'], edges: ['ab'] })
    registry.takeHighlighted()
    expect(buffers.highlightedNodes).toEqual([])
    buffers.setStyle('nodes', registry.bit('pinned'), { raise: true })
    registry.takeHighlighted()
    expect(buffers.highlightedNodes).toEqual([index('a'), index('c')])
    expect(buffers.highlightedEdges).toEqual([])
    buffers.setStyle('edges', registry.bit('pinned'), { raise: true })
    registry.takeHighlighted()
    expect(buffers.highlightedEdges).toEqual([model.edge('ab')?.index])
    buffers.setStyle('nodes', registry.bit('selected'), {})
    registry.set('selected', { nodes: ['b'] })
    registry.takeHighlighted()
    expect(buffers.highlightedNodes).toEqual([index('a'), index('c')])
  })

  it('orders raised elements by layer, then by index', () => {
    const model = createGraphModel()
    model.setMarks([nodes([{ id: 'a' }, { id: 'b' }, { id: 'c' }])])
    const changes = model.flush()
    const buffers = new StateBuffers()
    const index = (key: string) => model.node(key)?.index ?? -1
    const layer = (_kind: string, at: number) => (at === index('a') ? 1 : 0)
    const registry = new StateRegistry(model, buffers, null, layer)
    registry.apply(changes)
    registry.set('selected', { nodes: ['a', 'b', 'c'] })
    registry.takeHighlighted()
    expect(buffers.highlightedNodes).toEqual([index('b'), index('c'), index('a')])
  })

  it('orders raised nodes by layer, then by draw rank, and follows a new order', () => {
    const model = createGraphModel()
    model.setMarks([nodes([{ id: 'a' }, { id: 'b' }, { id: 'c' }])])
    const changes = model.flush()
    const buffers = new StateBuffers()
    const index = (key: string) => model.node(key)?.index ?? -1
    const order = { version: 1, ranks: [2, 0, 1] }
    const rankOf = (at: number) => order.ranks[at] ?? at
    const registry = new StateRegistry(model, buffers, null, null, (kind) =>
      kind === 'nodes' ? { version: order.version, rankOf } : null,
    )
    registry.apply(changes)
    registry.set('selected', { nodes: ['a', 'b', 'c'] })
    registry.takeHighlighted()
    expect(buffers.highlightedNodes).toEqual([index('b'), index('c'), index('a')])
    order.ranks = [0, 2, 1]
    order.version++
    registry.takeHighlighted()
    expect(buffers.highlightedNodes).toEqual([index('a'), index('c'), index('b')])
  })

  it('applies free states to elements that arrive later', () => {
    const model = createGraphModel()
    const buffers = new StateBuffers()
    const registry = new StateRegistry(model, buffers)
    registry.define(['muted'])
    registry.set('muted', { nodes: ['late'] })
    model.setMarks([nodes([{ id: 'late' }])])
    registry.apply(model.flush())
    expect(buffers.nodeMask[model.node('late')?.index ?? -1]).toBe(0b1000)
  })

  it('remaps members when the declared states change', () => {
    const { model, buffers, registry } = setup(['a'])
    registry.set('pinned', { nodes: ['a'] })
    expect(registry.define(['pinned'])).toBe(true)
    expect(registry.members('pinned').nodes).toEqual(['a'])
    expect(buffers.nodeMask[model.node('a')?.index ?? -1]).toBe(0b1000)
    expect(() => registry.members('muted')).toThrow('unknown state')
    expect(registry.define(['pinned'])).toBe(false)
  })

  it('reads no holder while nothing is folded', () => {
    const model = createGraphModel()
    model.setMarks([nodes(['a', 'b', 'g'].map((id) => ({ id })))])
    const changes = model.flush()
    const buffers = new StateBuffers()
    const folds = { folding: vi.fn(() => false), holder: vi.fn((index: number) => index) }
    const registry = new StateRegistry(model, buffers, null, null, null, folds)
    registry.apply(changes)
    registry.set('selected', { nodes: ['a', 'b'] })
    registry.set('hovered', { nodes: ['g'] })
    expect(folds.holder).not.toHaveBeenCalled()
    expect(folds.folding).toHaveBeenCalledTimes(2)
  })

  it('writes the selection of a hidden node on its holder, and only the selection', () => {
    const model = createGraphModel()
    model.setMarks([nodes(['a', 'b', 'g'].map((id) => ({ id })))])
    const changes = model.flush()
    const buffers = new StateBuffers()
    const a = model.node('a')?.index ?? -1
    const g = model.node('g')?.index ?? -1
    let folding = true
    const folds = { folding: () => folding, holder: (index: number) => (index === a ? g : index) }
    const registry = new StateRegistry(model, buffers, null, null, null, folds)
    registry.define(['muted'])
    registry.apply(changes)
    registry.set('selected', { nodes: ['a'] })
    registry.set('muted', { nodes: ['a'] })
    expect(buffers.nodeMask[g]).toBe(0b1)
    registry.set('hovered', { nodes: ['g'] })
    expect(buffers.nodeMask[g]).toBe(0b11)
    folding = false
    registry.apply(model.flush())
    expect(buffers.nodeMask[g]).toBe(0b10)
  })
})
