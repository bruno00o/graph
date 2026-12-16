import { describe, expect, it } from 'vitest'
import { createGraphModel } from '../core/graph-model'
import { Projection } from '../core/projection'
import { createScene } from '../core/scene'
import { StateBuffers } from '../core/state-buffers'
import { builtInStates } from '../core/state-names'
import { defineGraph } from '../define-graph'
import { edges, nodes } from '../marks'
import { resolvedOf } from '../resolved-definition'
import type { Key } from '../types'
import { StateRegistry } from './state-registry'

type Item = { id: string; parent: string | null }
type Link = { id: string; from: string; to: string; kind: string }

function random(seed: number) {
  let state = seed >>> 0 || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}

const groupIds = ['g0', 'g1']
const leafIds = ['n0', 'n1', 'n2', 'n3', 'n4', 'n5']
const stateNames = ['s0', 's1', 's2', 's3']
const linkIds = ['l0', 'l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8', 'l9', 'l10', 'l11']
const kinds = ['k0', 'k1']

function pick<T>(list: readonly T[], next: () => number): T {
  return list[Math.floor(next() * list.length)] as T
}

function itemsOf(next: () => number): Item[] {
  return [
    ...groupIds.map((id) => ({ id, parent: null })),
    ...leafIds.map((id) => ({
      id,
      parent: next() < 0.3 ? null : pick(groupIds, next),
    })),
  ]
}

function linksOf(next: () => number): Link[] {
  return linkIds.map((id) => ({
    id,
    from: pick(leafIds, next),
    to: pick(leafIds, next),
    kind: pick(kinds, next),
  }))
}

describe('state masks of merged edges', () => {
  it('matches a naive count of the members, halves included', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const next = random(seed)
      const directed = next() < 0.5
      const halves = next() < 0.5
      const partial = new Set<string>(['s0', ...stateNames.slice(1).filter(() => next() < 0.5)])
      const hide = new Set<string>(stateNames.filter((name) => !partial.has(name) && next() < 0.3))
      let items = itemsOf(next)
      let links = linksOf(next)
      const model = createGraphModel()
      const scene = createScene()
      const projection = new Projection(model)
      const buffers = new StateBuffers()
      const registry = new StateRegistry(model, buffers, {
        indexOf: (key) => projection.edgeIndexOf(key),
        keysAt: (index, end) => projection.keysAt(index, end),
        halvedAt: (index) => projection.halvedAt(index),
      })
      const members = new Map<string, Set<Key>>(stateNames.map((name) => [name, new Set<Key>()]))
      const bits = new Map<string, number>()
      const internalBits = new Map<string, number>()
      let at = 0
      for (const name of [...builtInStates, ...stateNames]) {
        if (partial.has(name)) {
          internalBits.set(name, at)
          at++
        }
        bits.set(name, at)
        at++
      }
      const partialBits = [...stateNames]
        .filter((name) => partial.has(name))
        .map((name) => bits.get(name) ?? 0)
      const hideBits = [...stateNames]
        .filter((name) => hide.has(name))
        .map((name) => bits.get(name) ?? 0)

      const definition = () =>
        defineGraph({
          marks: [
            nodes<Item>(items, { parent: 'parent' }),
            edges<Link>(links, {
              name: 'links',
              source: 'from',
              target: 'to',
              merge: { by: 'kind', min: 2, directed, halves },
            }),
          ],
        })

      const render = () => {
        const defined = definition()
        model.setMarks(defined.marks)
        projection.setMarks(defined.marks)
        scene.setDefinition(resolvedOf(defined))
        const changes = model.flush()
        projection.window(null)
        const projected = projection.apply(changes)
        scene.apply(projection.view, projected.scene)
        scene.takeDirty()
        registry.define(stateNames, partial)
        registry.apply(changes)
        registry.refreshEdges(projected.edges)
      }

      const fold = (keys: Key[]) => {
        projection.setFolded(keys)
        const projected = projection.apply(model.flush())
        scene.apply(projection.view, projected.scene)
        scene.takeDirty()
        registry.refreshEdges(projected.edges)
      }

      const expected = (keys: readonly Key[] | null, own: Key): number => {
        if (keys === null) {
          let mask = 0
          for (const name of stateNames)
            if (members.get(name)?.has(own)) mask |= 1 << (bits.get(name) ?? 0)
          return mask
        }
        if (keys.length === 0) return 0
        let any = 0
        let all = -1
        for (const key of keys) {
          let mask = 0
          for (const name of stateNames)
            if (members.get(name)?.has(key)) mask |= 1 << (bits.get(name) ?? 0)
          any |= mask
          all &= mask
        }
        let hide = 0
        for (const bit of hideBits) hide |= 1 << bit
        let extra = 0
        for (const bit of partialBits) {
          if (((any >>> bit) & 1) === 1 && ((all >>> bit) & 1) === 0) {
            const name = [...bits.entries()].find(([, bitOf]) => bitOf === bit)?.[0] ?? ''
            extra |= 1 << (internalBits.get(name) ?? 0)
          }
        }
        return ((any & ~hide) | extra | (all & hide)) >>> 0
      }

      const check = (step: number) => {
        for (const record of model.edges()) {
          const display = projection.edgeIndexOf(record.key)
          if (display < 0) continue
          const keys = projection.keysAt(display)
          const mask = expected(keys, record.key)
          if ((buffers.edgeMask[display] ?? 0) !== mask) {
            throw new Error(
              `seed ${seed} step ${step}: mask of ${String(record.key)} is ${buffers.edgeMask[display]}, expected ${mask}`,
            )
          }
          if (projection.halvedAt(display)) {
            const near = expected(projection.keysAt(display, 'source'), record.key)
            const far = expected(projection.keysAt(display, 'target'), record.key)
            if ((buffers.halfMask(display, 'source') ?? 0) !== near) {
              throw new Error(`seed ${seed} step ${step}: near half of ${String(record.key)}`)
            }
            if ((buffers.halfMask(display, 'target') ?? 0) !== far) {
              throw new Error(`seed ${seed} step ${step}: far half of ${String(record.key)}`)
            }
          }
        }
      }

      render()
      for (const name of hide) buffers.setStyle('edges', bits.get(name) ?? 0, { hide: true })
      for (let step = 0; step < 12; step++) {
        const roll = next()
        if (roll < 0.25) {
          const at = Math.floor(next() * linkIds.length)
          links = links.map((link, index) =>
            index === at
              ? {
                  ...link,
                  from: pick(leafIds, next),
                  to: pick(leafIds, next),
                  kind: pick(kinds, next),
                }
              : link,
          )
          render()
        } else if (roll < 0.45) {
          const id = pick(leafIds, next)
          items = items.map((item) =>
            item.id === id
              ? {
                  ...item,
                  parent: next() < 0.4 ? null : pick(groupIds, next),
                }
              : item,
          )
          render()
        } else if (roll < 0.6) {
          fold(next() < 0.5 ? [] : [pick(groupIds, next)])
        } else {
          const name = pick(stateNames, next)
          if (next() < 0.5) {
            const set = members.get(name) ?? new Set<Key>()
            for (const link of links) if (next() < 0.4) set.add(link.id)
            for (const key of [...set]) if (next() < 0.4) set.delete(key)
            registry.set(name, { edges: [...set] })
          } else {
            const link = pick(links, next)
            const add = next() < 0.5
            if (add) registry.add(name, { edges: [link.id] })
            else registry.remove(name, { edges: [link.id] })
            const set = members.get(name) ?? new Set<Key>()
            if (add) set.add(link.id)
            else set.delete(link.id)
          }
        }
        check(step)
      }
      expect(buffers.edgeMask.length).toBeGreaterThan(0)
    }
  })
})
