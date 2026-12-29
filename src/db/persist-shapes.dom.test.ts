import {
  createCollection,
  debounceStrategy,
  localOnlyCollectionOptions,
  throttleStrategy,
} from '@tanstack/db'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineGraph } from '../define-graph'
import { createShapeEditor, type ShapeEditor } from '../editor/editor'
import type { ShapeEdit } from '../editor/edits'
import { linkEditor } from '../editor/link'
import { createGraphHost, type GraphInstance } from '../host/mount-graph'
import { shapes } from '../shapes'
import { type FakeDom, fakeRenderer, installDom } from '../testing/dom'
import type { Key, ShapeGeometry, ShapeMark } from '../types'
import { persistShapes } from './index'

interface Zone {
  readonly id: string
  readonly geometry: ShapeGeometry
  readonly tone: string
  readonly rank?: number
}

const start: Zone[] = [
  { id: 'box', tone: 'warm', geometry: { x: -250, y: -200, width: 100, height: 100 } },
  {
    id: 'tri',
    tone: 'cold',
    geometry: {
      rings: [
        [
          { x: 50, y: -200 },
          { x: 250, y: -200 },
          { x: 150, y: -50 },
        ],
      ],
    },
  },
]

let dom: FakeDom
let serial = 0

vi.mock('../webgl/renderer', () => ({
  createWebglRenderer: () => fakeRenderer(),
  createSharedRenderer: () => fakeRenderer(),
}))

function zoneCollection(save: () => Promise<void> = async () => {}) {
  return createCollection(
    localOnlyCollectionOptions({
      id: `zones-${serial++}`,
      getKey: (zone: Zone) => zone.id,
      initialData: start,
      onUpdate: save,
    }),
  )
}

type Zones = ReturnType<typeof zoneCollection>

function mount(collection: Zones): GraphInstance<'saving'> {
  const container = document.createElement('div')
  document.body.append(container)
  const graph = createGraphHost(
    container,
    {
      definition: defineGraph({
        marks: [shapes(collection, { name: 'zones', order: 'rank' })],
        states: { saving: { opacity: 0.5 } },
        interaction: { keyboard: true },
      }),
      ariaLabel: 'graph',
      initialView: { x: 0, y: 0, zoom: 1 },
    },
    fakeRenderer,
  ) as unknown as GraphInstance<'saving'>
  dom.flushFrames()
  return graph
}

function pointer(
  graph: GraphInstance<'saving'>,
  type: string,
  x: number,
  y: number,
  cancelled = false,
): void {
  const canvas = graph.element.querySelector('canvas')
  if (!canvas) throw new Error('no canvas')
  canvas.dispatchEvent(
    new PointerEvent(cancelled ? 'pointercancel' : type, {
      clientX: x + 400,
      clientY: y + 300,
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      bubbles: true,
      cancelable: true,
    }),
  )
}

function press(graph: GraphInstance<'saving'>, x: number, y: number): void {
  pointer(graph, 'pointermove', x, y)
  pointer(graph, 'pointerdown', x, y)
}

function drag(
  graph: GraphInstance<'saving'>,
  from: readonly [number, number],
  to: readonly [number, number],
): void {
  press(graph, from[0], from[1])
  pointer(graph, 'pointermove', (from[0] + to[0]) / 2, (from[1] + to[1]) / 2)
  pointer(graph, 'pointermove', to[0], to[1])
  pointer(graph, 'pointerup', to[0], to[1])
  dom.flushFrames()
}

function key(graph: GraphInstance<'saving'>, name: string): void {
  graph.element.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
  )
  dom.flushFrames()
}

function lostKeys(editor: ShapeEditor): Key[] {
  const lost: Key[] = []
  editor.on('editlost', ({ edits }) => {
    for (const edit of edits) lost.push(edit.key)
  })
  return lost
}

beforeEach(() => {
  dom = installDom()
})

afterEach(() => {
  vi.useRealTimers()
  dom.restore()
})

describe('persistShapes', () => {
  describe('after a live gesture', () => {
    const box = start[0]?.geometry
    const tri = start[1]?.geometry

    function live(options: { readonly flush?: boolean } = {}) {
      vi.useFakeTimers({ toFake: ['Date', 'performance'] })
      const collection = zoneCollection()
      const graph = mount(collection)
      const editor = createShapeEditor(graph)
      const persistence = persistShapes(editor, { collection, live: 0 })
      const flush = () => {
        if (options.flush !== false) dom.flushFrames()
      }
      const at = (id: string) => collection.get(id)?.geometry
      const move = (from: readonly [number, number], ...to: (readonly [number, number])[]) => {
        press(graph, from[0], from[1])
        for (const [x, y] of to) {
          pointer(graph, 'pointermove', x, y)
          flush()
        }
      }
      const release = (x: number, y: number) => {
        pointer(graph, 'pointermove', x, y)
        pointer(graph, 'pointerup', x, y)
        flush()
      }
      return { collection, graph, editor, persistence, at, move, release }
    }

    it.each([true, false])('undoes and redoes a move, frames between writes: %s', (flush) => {
      const { graph, editor, at, move, release } = live({ flush })
      move([-200, -150], [-180, -150], [-150, -150])
      release(-150, -150)
      expect(at('box')).toMatchObject({ x: -200 })
      expect(editor.store.state.canUndo).toBe(true)
      dom.flushFrames()
      editor.undo()
      dom.flushFrames()
      expect(at('box')).toEqual(box)
      expect(editor.store.state).toMatchObject({ canUndo: false, canRedo: true, pending: [] })
      editor.redo()
      dom.flushFrames()
      expect(at('box')).toMatchObject({ x: -200 })
      editor.undo()
      expect(at('box')).toEqual(box)
      graph.destroy()
    })

    it('undoes one gesture after the other', () => {
      const { graph, editor, at, move, release } = live()
      move([-200, -150], [-180, -150], [-150, -150])
      release(-150, -150)
      move([-150, -150], [-130, -150], [-100, -150])
      release(-90, -150)
      expect(at('box')).toMatchObject({ x: -140 })
      editor.undo()
      dom.flushFrames()
      expect(at('box')).toMatchObject({ x: -200 })
      editor.undo()
      dom.flushFrames()
      expect(at('box')).toEqual(box)
      editor.redo()
      dom.flushFrames()
      editor.redo()
      dom.flushFrames()
      expect(at('box')).toMatchObject({ x: -140 })
      graph.destroy()
    })

    it.each([true, false])('keeps the history through a cancelled gesture: %s', (flush) => {
      const { graph, editor, at, move, release } = live({ flush })
      move([-200, -150], [-150, -150])
      release(-150, -150)
      dom.flushFrames()
      move([-150, -150], [-130, -150], [-100, -150])
      editor.cancel()
      expect(at('box')).toMatchObject({ x: -200 })
      dom.flushFrames()
      expect(editor.store.state.canUndo).toBe(true)
      editor.undo()
      dom.flushFrames()
      expect(at('box')).toEqual(box)
      move([-200, -150], [-180, -150])
      editor.cancel()
      dom.flushFrames()
      expect(editor.store.state.canRedo).toBe(true)
      graph.destroy()
    })

    it('undoes a move of several shapes as one', () => {
      const { graph, editor, at, move, release } = live()
      graph.selection.set({ shapes: ['box', 'tri'] })
      move([-200, -150], [-180, -150], [-150, -150])
      release(-140, -150)
      expect(at('tri')).not.toEqual(tri)
      editor.undo()
      expect([at('box'), at('tri')]).toEqual([box, tri])
      graph.destroy()
    })

    it('undoes a resize and the move of a point', () => {
      const { graph, editor, at, move, release } = live()
      graph.selection.set({ shapes: ['box'] })
      dom.flushFrames()
      move([-150, -100], [-130, -90], [-100, -50])
      release(-100, -50)
      expect(at('box')).toEqual({ x: -250, y: -200, width: 150, height: 150 })
      editor.undo()
      dom.flushFrames()
      expect(at('box')).toEqual(box)
      graph.selection.set({ shapes: ['tri'] })
      dom.flushFrames()
      move([250, -200], [270, -210], [280, -220])
      release(290, -230)
      expect(at('tri')).not.toEqual(tri)
      editor.undo()
      dom.flushFrames()
      expect(at('tri')).toEqual(tri)
      editor.redo()
      expect(at('tri')).toMatchObject({ rings: [[{}, { x: 290, y: -230 }, {}]] })
      graph.destroy()
    })

    it('skips the undo of a shape that someone else changed after the release', () => {
      const { collection, graph, editor, at, move, release } = live()
      const theirs = { x: 0, y: 0, width: 10, height: 10 }
      move([-200, -150], [-180, -150], [-150, -150])
      release(-140, -150)
      collection.update('box', (draft) => {
        draft.geometry = theirs
      })
      dom.flushFrames()
      expect(editor.store.state.canUndo).toBe(false)
      editor.undo()
      expect(at('box')).toEqual(theirs)
      graph.destroy()
    })

    it('goes back to what someone else wrote during the gesture', () => {
      const { collection, graph, editor, at, move, release } = live()
      const theirs = { x: 0, y: 0, width: 10, height: 10 }
      const write = () => {
        collection.update('box', (draft) => {
          draft.geometry = theirs
        })
        dom.flushFrames()
      }
      move([-200, -150], [-180, -150])
      write()
      pointer(graph, 'pointermove', -150, -150)
      dom.flushFrames()
      expect(at('box')).toMatchObject({ x: -200 })
      release(-140, -150)
      editor.undo()
      dom.flushFrames()
      expect(at('box')).toEqual(theirs)
      move([5, 5], [20, 5])
      collection.update('box', (draft) => {
        draft.geometry = { x: 40, y: 40, width: 10, height: 10 }
      })
      dom.flushFrames()
      editor.cancel()
      expect(at('box')).toEqual({ x: 40, y: 40, width: 10, height: 10 })
      graph.destroy()
    })

    it.each(['remove', 'duplicate', 'raise'] as const)(
      'puts the shape back on cancel after the %s of another one',
      (method) => {
        const { graph, editor, at, move } = live()
        move([-200, -150], [-150, -150])
        editor[method](['tri'])
        dom.flushFrames()
        expect(editor.store.state.gesture?.keys).toEqual(['box'])
        editor.cancel()
        expect(at('box')).toEqual(box)
        graph.destroy()
      },
    )

    it('brings a shape removed during its own gesture back where it was', () => {
      const { collection, graph, editor, at, move } = live()
      move([-200, -150], [-150, -150])
      editor.remove(['box'])
      dom.flushFrames()
      expect(collection.has('box')).toBe(false)
      expect(editor.store.state.gesture).toBeNull()
      editor.undo()
      dom.flushFrames()
      expect(at('box')).toEqual(box)
      graph.destroy()
    })

    it('puts the shape back when its mark leaves the definition', () => {
      const { graph, editor, at, move } = live()
      move([-200, -150], [-150, -150])
      graph.update({
        definition: defineGraph({ marks: [], states: { saving: { opacity: 0.5 } } }),
      } as never)
      dom.flushFrames()
      expect(editor.store.state.gesture).toBeNull()
      expect(at('box')).toEqual(box)
      graph.destroy()
    })

    it('puts the shape back when the graph goes', () => {
      const { graph, at, move } = live()
      move([-200, -150], [-150, -150])
      graph.destroy()
      expect(at('box')).toEqual(box)
    })

    it('puts the shape back when the saving stops, and again when it starts anew', () => {
      const { collection, graph, editor, persistence, at, move } = live()
      move([-200, -150], [-150, -150])
      persistence.stop()
      expect(at('box')).toEqual(box)
      const next = persistShapes(editor, { collection, live: 0 })
      pointer(graph, 'pointermove', -140, -150)
      expect(at('box')).toMatchObject({ x: -190 })
      persistence.stop()
      expect(at('box')).toMatchObject({ x: -190 })
      editor.cancel()
      expect(at('box')).toEqual(box)
      next.stop()
      graph.destroy()
    })

    it('undoes to the start when the data answers late', async () => {
      const collection = zoneCollection()
      const graph = mount(collection)
      const editor = createShapeEditor(graph)
      persistShapes(editor, {
        collection,
        live: 0,
        mutationFn: vi.fn(async ({ transaction }) => {
          collection.utils.acceptMutations(transaction)
        }),
      })
      press(graph, -200, -150)
      for (const x of [-190, -180, -170]) {
        pointer(graph, 'pointermove', x, -150)
        await new Promise((resolve) => setTimeout(resolve, 5))
        dom.flushFrames()
      }
      pointer(graph, 'pointerup', -170, -150)
      dom.flushFrames()
      await vi.waitFor(() => expect(collection.get('box')?.geometry).toMatchObject({ x: -220 }))
      editor.undo()
      dom.flushFrames()
      expect(collection.get('box')?.geometry).toEqual(box)
      graph.destroy()
    })
  })

  describe.each([
    ['the handlers of the collection', false],
    ['mutationFn', true],
  ])('when %s keep the writes of a gesture and refuse its release', (_, mutated) => {
    const box = start[0]?.geometry

    function refusing() {
      let refused = false
      const collection = zoneCollection(async () => {
        if (refused) throw new Error('refused')
      })
      const graph = mount(collection)
      const editor = createShapeEditor(graph)
      if (mutated) {
        persistShapes(editor, {
          collection,
          live: 0,
          strategy: throttleStrategy({ wait: 1, leading: true, trailing: true }),
          mutationFn: vi.fn(async ({ transaction }) => {
            if (refused) throw new Error('refused')
            collection.utils.acceptMutations(transaction)
          }),
        })
      } else {
        persistShapes(editor, { collection, live: 0 })
      }
      const lost = lostKeys(editor)
      const at = (id: string) => collection.get(id)?.geometry
      const turn = async () => {
        await new Promise((resolve) => setTimeout(resolve, 8))
        dom.flushFrames()
      }
      const gesture = async (
        from: readonly [number, number],
        moves: readonly (readonly [number, number])[],
        end: readonly [number, number],
        saved: boolean,
        alone = true,
      ) => {
        const before = lost.length
        press(graph, from[0], from[1])
        for (const [x, y] of moves) {
          await turn()
          pointer(graph, 'pointermove', x, y)
        }
        if (!alone) await turn()
        refused = !saved
        pointer(graph, 'pointermove', end[0], end[1])
        pointer(graph, 'pointerup', end[0], end[1])
        dom.flushFrames()
        if (!saved) await vi.waitFor(() => expect(lost.length).toBeGreaterThan(before))
        await turn()
        refused = false
      }
      const step = async (name: 'undo' | 'redo') => {
        editor[name]()
        await turn()
      }
      return { collection, graph, editor, at, gesture, step, turn }
    }

    it.each([
      ['in a write of its own', true],
      ['in the last write of the gesture', false],
    ])(
      'undoes to before the gesture, and redoes to the last write kept, refused %s',
      async (_, alone) => {
        const { graph, editor, at, gesture, step } = refusing()
        await gesture(
          [-200, -150],
          [
            [-190, -150],
            [-180, -150],
          ],
          [-150, -150],
          false,
          alone,
        )
        const kept = at('box')
        expect(kept).not.toEqual(box)
        expect(kept).not.toMatchObject({ x: -200 })
        expect(editor.store.state).toMatchObject({ canUndo: true, pending: [] })
        await step('undo')
        expect(at('box')).toEqual(box)
        expect(editor.store.state).toMatchObject({ canUndo: false, canRedo: true })
        await step('redo')
        expect(at('box')).toEqual(kept)
        await step('undo')
        expect(at('box')).toEqual(box)
        graph.destroy()
      },
    )

    it('keeps the gestures before it in the history', async () => {
      const { graph, editor, at, gesture, step } = refusing()
      await gesture([-200, -150], [[-190, -150]], [-180, -150], true)
      const first = at('box')
      expect(first).toMatchObject({ x: -230 })
      await gesture(
        [-180, -150],
        [
          [-170, -150],
          [-160, -150],
        ],
        [-120, -150],
        false,
      )
      await step('undo')
      expect(at('box')).toEqual(first)
      expect(editor.store.state.canUndo).toBe(true)
      await step('undo')
      expect(at('box')).toEqual(box)
      graph.destroy()
    })

    it('takes back several shapes as one', async () => {
      const { graph, editor, at, gesture, step } = refusing()
      const tri = at('tri')
      graph.selection.set({ shapes: ['box', 'tri'] } as never)
      await gesture(
        [-200, -150],
        [
          [-190, -150],
          [-180, -150],
        ],
        [-150, -150],
        false,
      )
      expect(at('box')).not.toEqual(box)
      expect(at('tri')).not.toEqual(tri)
      expect(editor.store.state.canUndo).toBe(true)
      await step('undo')
      expect(at('box')).toEqual(box)
      expect(at('tri')).toEqual(tri)
      graph.destroy()
    })

    it('takes back a resize', async () => {
      const { graph, at, gesture, step } = refusing()
      graph.selection.set({ shapes: ['box'] } as never)
      dom.flushFrames()
      await gesture(
        [-150, -100],
        [
          [-140, -90],
          [-130, -80],
        ],
        [-100, -50],
        false,
      )
      expect(at('box')).toMatchObject({ x: -250, y: -200 })
      expect(at('box')).not.toEqual(box)
      await step('undo')
      expect(at('box')).toEqual(box)
      graph.destroy()
    })

    it('leaves the shape alone once someone else has changed it', async () => {
      const { collection, graph, editor, at, gesture, step, turn } = refusing()
      const theirs = { x: 0, y: 0, width: 10, height: 10 }
      await gesture(
        [-200, -150],
        [
          [-190, -150],
          [-180, -150],
        ],
        [-150, -150],
        false,
      )
      collection.update('box', (draft) => {
        draft.geometry = theirs
      })
      await turn()
      expect(editor.store.state.canUndo).toBe(false)
      await step('undo')
      expect(at('box')).toEqual(theirs)
      graph.destroy()
    })

    it('offers nothing once the release is saved and someone else writes a step of the gesture', async () => {
      const { collection, graph, editor, at, turn } = refusing()
      press(graph, -200, -150)
      pointer(graph, 'pointermove', -190, -150)
      await turn()
      const passed = structuredClone(at('box')) as ShapeGeometry
      pointer(graph, 'pointermove', -180, -150)
      pointer(graph, 'pointermove', -150, -150)
      pointer(graph, 'pointerup', -150, -150)
      await turn()
      expect(at('box')).toMatchObject({ x: -200 })
      expect(editor.store.state.canUndo).toBe(true)
      collection.update('box', (draft) => {
        draft.geometry = passed as never
      })
      await turn()
      expect(editor.store.state.canUndo).toBe(false)
      graph.destroy()
    })

    it.each([
      ['on its way', false],
      ['saved', true],
    ])(
      'offers nothing after a write of someone else when the last position was already %s at the release',
      async (_, saved) => {
        const { collection, graph, editor, at, turn } = refusing()
        press(graph, -200, -150)
        pointer(graph, 'pointermove', -190, -150)
        await vi.waitFor(() => expect(at('box')).toMatchObject({ x: -240 }))
        const passed = structuredClone(at('box')) as ShapeGeometry
        pointer(graph, 'pointermove', -150, -150)
        await vi.waitFor(() => expect(at('box')).toMatchObject({ x: -200 }), { interval: 1 })
        if (saved) await turn()
        pointer(graph, 'pointerup', -150, -150)
        await turn()
        expect(editor.store.state).toMatchObject({ canUndo: true, pending: [] })
        collection.update('box', (draft) => {
          draft.geometry = passed as never
        })
        await turn()
        expect(editor.store.state.canUndo).toBe(false)
        editor.undo()
        await turn()
        expect(at('box')).toEqual(passed)
        graph.destroy()
      },
    )

    it('stays at the start when every write of the gesture is refused', async () => {
      const { graph, editor, at, gesture, step } = refusing()
      await gesture([-200, -150], [[-190, -150]], [-180, -150], true)
      const first = at('box')
      await gesture([-180, -150], [], [-120, -150], false)
      expect(at('box')).toEqual(first)
      expect(editor.store.state.canUndo).toBe(true)
      await step('undo')
      expect(at('box')).toEqual(box)
      graph.destroy()
    })
  })

  it('writes the outline of a moved shape, and the draft falls when the row comes back', () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph)
    const { stop } = persistShapes(editor, { collection })
    const before = collection.get('box')
    drag(graph, [-200, -150], [-150, -150])
    expect(collection.get('box')).toMatchObject({
      id: 'box',
      tone: 'warm',
      geometry: { x: -200, y: -200, width: 100, height: 100 },
    })
    expect(before?.geometry).toEqual({ x: -250, y: -200, width: 100, height: 100 })
    expect(editor.store.state.pending).toEqual([])
    expect(graph.pick({ x: 210, y: 150 })?.key).toBe('box')
    stop()
    drag(graph, [-150, -150], [-100, -150])
    expect(collection.get('box')?.geometry).toEqual({ x: -200, y: -200, width: 100, height: 100 })
    graph.destroy()
  })

  it('sends only the changed fields to the mutation function', async () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph)
    const mutationFn = vi.fn(async ({ transaction }) => {
      collection.utils.acceptMutations(transaction)
    })
    persistShapes(editor, { collection, mutationFn })
    drag(graph, [-200, -150], [-150, -150])
    await vi.waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(1))
    const [{ transaction }] = mutationFn.mock.calls[0] ?? []
    expect(transaction.mutations).toHaveLength(1)
    expect(transaction.mutations[0]).toMatchObject({ type: 'update', key: 'box' })
    expect(transaction.mutations[0].changes).toEqual({
      geometry: { x: -200, y: -200, width: 100, height: 100 },
    })
    graph.destroy()
  })

  it('rolls back a failed write and emits editlost', async () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph)
    const lost = lostKeys(editor)
    let refuse: () => void = () => {}
    const mutationFn = vi.fn(
      () =>
        new Promise<void>((_, reject) => {
          refuse = () => reject(new Error('refused'))
        }),
    )
    persistShapes(editor, { collection, mutationFn, pendingState: 'saving' })
    drag(graph, [-200, -150], [-150, -150])
    expect(collection.get('box')?.geometry).toMatchObject({ x: -200 })
    expect(graph.states.get('saving').shapes).toEqual(['box'])
    await vi.waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(1))
    dom.flushFrames()
    expect(editor.store.state.pending).toEqual([])
    refuse()
    await vi.waitFor(() => expect(lost).toEqual(['box']))
    expect(collection.get('box')?.geometry).toMatchObject({ x: -250 })
    await vi.waitFor(() => expect(graph.states.get('saving').shapes).toEqual([]))
    dom.flushFrames()
    expect(graph.pick({ x: 160, y: 150 })?.key).toBe('box')
    graph.destroy()
  })

  it('drops the draft of an edit that the row already holds', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph, { hold: 500 })
    const lost = lostKeys(editor)
    persistShapes(editor, { collection })
    press(graph, -200, -150)
    pointer(graph, 'pointermove', -150, -150)
    pointer(graph, 'pointermove', -200, -150)
    pointer(graph, 'pointerup', -200, -150)
    dom.flushFrames()
    expect(editor.store.state.pending).toEqual([])
    vi.advanceTimersByTime(1000)
    expect(lost).toEqual([])
    graph.destroy()
  })

  it('removes rows', () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph)
    persistShapes(editor, { collection })
    graph.selection.set({ shapes: ['tri'] })
    graph.element.focus()
    key(graph, 'Delete')
    expect(collection.has('tri')).toBe(false)
    expect(graph.count()).toMatchObject({ shapes: 1 })
    graph.destroy()
  })

  it('writes during the gesture with live, and puts the shape back on cancel', () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph)
    persistShapes(editor, { collection, live: true })
    press(graph, -200, -150)
    pointer(graph, 'pointermove', -150, -150)
    expect(collection.get('box')?.geometry).toMatchObject({ x: -200 })
    dom.flushFrames()
    expect(editor.store.state.gesture?.type).toBe('move')
    graph.element.focus()
    key(graph, 'Escape')
    expect(editor.store.state.gesture).toBeNull()
    expect(collection.get('box')?.geometry).toEqual({ x: -250, y: -200, width: 100, height: 100 })
    graph.destroy()
  })

  it('puts a reshaped outline back when a live gesture is cancelled or the editor goes', () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] })
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph)
    persistShapes(editor, { collection, live: 0 })
    const triangle = collection.get('tri')?.geometry
    graph.selection.set({ shapes: ['tri'] })
    dom.flushFrames()
    press(graph, 250, -200)
    pointer(graph, 'pointermove', 270, -210)
    expect(collection.get('tri')?.geometry).not.toEqual(triangle)
    pointer(graph, 'pointerup', 270, -210, true)
    expect(collection.get('tri')?.geometry).toEqual(triangle)
    press(graph, 250, -200)
    pointer(graph, 'pointermove', 270, -210)
    expect(collection.get('tri')?.geometry).not.toEqual(triangle)
    editor.destroy()
    expect(collection.get('tri')?.geometry).toEqual(triangle)
    graph.destroy()
  })

  it('puts the shape back when the tool changes during a live gesture', () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph)
    persistShapes(editor, { collection, live: true })
    press(graph, -200, -150)
    pointer(graph, 'pointermove', -150, -150)
    expect(collection.get('box')?.geometry).toMatchObject({ x: -200 })
    editor.setTool('rectangle')
    expect(editor.store.state).toMatchObject({ gesture: null, tool: 'rectangle' })
    expect(collection.get('box')?.geometry).toEqual({ x: -250, y: -200, width: 100, height: 100 })
    pointer(graph, 'pointermove', -140, -150)
    pointer(graph, 'pointerup', -140, -150)
    expect(collection.get('box')?.geometry).toEqual({ x: -250, y: -200, width: 100, height: 100 })
    expect(collection.size).toBe(2)
    editor.update({ tool: 'select' })
    press(graph, -200, -150)
    pointer(graph, 'pointermove', -150, -150)
    editor.update({ tool: 'circle' })
    expect(collection.get('box')?.geometry).toEqual({ x: -250, y: -200, width: 100, height: 100 })
    graph.destroy()
  })

  it('puts the shape back when its mark leaves the editor during a live gesture', () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph, { marks: ['zones'] })
    persistShapes(editor, { collection, live: true })
    press(graph, -200, -150)
    pointer(graph, 'pointermove', -150, -150)
    editor.update({ marks: new Set(['zones']) })
    expect(editor.store.state.gesture?.type).toBe('move')
    editor.update({ marks: [] })
    expect(editor.store.state.gesture).toBeNull()
    expect(collection.get('box')?.geometry).toEqual({ x: -250, y: -200, width: 100, height: 100 })
    pointer(graph, 'pointerup', -150, -150)
    expect(collection.get('box')?.geometry).toEqual({ x: -250, y: -200, width: 100, height: 100 })
    graph.destroy()
  })

  it('merges live writes into the paced transaction and loses only the release', async () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph)
    const lost: ShapeEdit[][] = []
    editor.on('editlost', ({ edits }) => lost.push([...edits]))
    const mutationFn = vi.fn(async () => {
      throw new Error('refused')
    })
    persistShapes(editor, {
      collection,
      mutationFn,
      live: 0,
      strategy: debounceStrategy({ wait: 20 }),
    })
    press(graph, -200, -150)
    pointer(graph, 'pointermove', -190, -150)
    pointer(graph, 'pointermove', -180, -150)
    pointer(graph, 'pointerup', -170, -150)
    expect(collection.get('box')?.geometry).toMatchObject({ x: -230 })
    await vi.waitFor(() => expect(lost).toHaveLength(1))
    expect(mutationFn).toHaveBeenCalledTimes(1)
    expect(lost[0]?.map((edit) => edit.key)).toEqual(['box'])
    expect(collection.get('box')?.geometry).toMatchObject({ x: -250 })
    graph.destroy()
  })

  it('paces live writes and writes the release at once', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] })
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph)
    const writes: unknown[] = []
    collection.subscribeChanges((changes) => {
      for (const change of changes) writes.push(change.value.geometry)
    })
    persistShapes(editor, { collection, live: 200 })
    press(graph, -200, -150)
    pointer(graph, 'pointermove', -190, -150)
    pointer(graph, 'pointermove', -180, -150)
    pointer(graph, 'pointermove', -170, -150)
    expect(writes).toHaveLength(1)
    vi.advanceTimersByTime(200)
    expect(writes).toHaveLength(2)
    pointer(graph, 'pointermove', -160, -150)
    pointer(graph, 'pointerup', -160, -150)
    expect(writes).toHaveLength(3)
    vi.advanceTimersByTime(1000)
    expect(writes).toHaveLength(3)
    expect(collection.get('box')?.geometry).toMatchObject({ x: -210 })
    graph.destroy()
  })

  it('keeps the gesture through a change from elsewhere, and the release wins', () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph)
    persistShapes(editor, { collection })
    press(graph, -200, -150)
    pointer(graph, 'pointermove', -150, -150)
    collection.update('box', (draft) => {
      draft.geometry = { x: 0, y: 0, width: 10, height: 10 }
    })
    dom.flushFrames()
    expect(editor.store.state.gesture?.type).toBe('move')
    pointer(graph, 'pointermove', -140, -150)
    pointer(graph, 'pointerup', -140, -150)
    expect(collection.get('box')?.geometry).toEqual({ x: -190, y: -200, width: 100, height: 100 })
    graph.destroy()
  })

  it('ends the gesture when the row is removed elsewhere', () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph)
    const edits: ShapeEdit[] = []
    editor.on('edit', (event) => edits.push(...event.edits))
    persistShapes(editor, { collection, live: true })
    press(graph, -200, -150)
    pointer(graph, 'pointermove', -150, -150)
    collection.delete('box')
    dom.flushFrames()
    expect(editor.store.state.gesture).toBeNull()
    pointer(graph, 'pointerup', -140, -150)
    expect(edits).toEqual([])
    expect(collection.has('box')).toBe(false)
    graph.destroy()
  })

  it('puts the other shapes of a live gesture back when one is removed elsewhere', () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph)
    persistShapes(editor, { collection, live: 0 })
    graph.selection.set({ shapes: ['box', 'tri'] })
    dom.flushFrames()
    press(graph, -200, -150)
    pointer(graph, 'pointermove', -150, -150)
    expect(collection.get('tri')?.geometry).not.toEqual(start[1]?.geometry)
    collection.delete('box')
    dom.flushFrames()
    expect(editor.store.state.gesture).toBeNull()
    expect(collection.get('tri')?.geometry).toEqual(start[1]?.geometry)
    dom.flushFrames()
    expect(graph.count()).toMatchObject({ shapes: 1 })
    graph.destroy()
  })

  it('holds shapes in the pending state until their write is done', async () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph)
    let accept: () => void = () => {}
    const mutationFn = vi.fn(
      ({ transaction }) =>
        new Promise<void>((resolve) => {
          accept = () => {
            collection.utils.acceptMutations(transaction)
            resolve()
          }
        }),
    )
    persistShapes(editor, { collection, mutationFn, pendingState: 'saving' })
    drag(graph, [-200, -150], [-150, -150])
    expect(graph.states.get('saving').shapes).toEqual(['box'])
    await vi.waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(1))
    accept()
    await vi.waitFor(() => expect(graph.states.get('saving').shapes).toEqual([]))
    expect(collection.get('box')?.geometry).toMatchObject({ x: -200 })
    graph.destroy()
  })

  it('inserts new shapes with create, and keeps to its mark', () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    const handlers = new Set<(event: { edits: readonly ShapeEdit[] }) => void>()
    const editor = {
      on: (_: string, handler: (event: { edits: readonly ShapeEdit[] }) => void) => {
        handlers.add(handler)
        return () => handlers.delete(handler)
      },
    } as unknown as ShapeEditor
    linkEditor(editor, {
      graph,
      watch: () => () => {},
      handOver: () => [],
      answer: () => {},
      saved: () => {},
      lose: () => {},
    })
    persistShapes(editor, {
      collection,
      mark: 'zones',
      create: (edit) => ({ id: String(edit.key), tone: 'new', geometry: edit.geometry }),
    })
    const geometry = { x: 0, y: 0, width: 5, height: 5 }
    for (const handler of handlers) {
      handler({
        edits: [
          { type: 'add', key: 'other', mark: 'elsewhere', geometry },
          { type: 'add', key: 'new', mark: 'zones', geometry },
        ],
      })
    }
    expect(collection.get('new')).toMatchObject({ id: 'new', tone: 'new', geometry })
    expect(collection.has('other')).toBe(false)
    graph.destroy()
  })

  it('saves drawn shapes, copies, orders and undos from the editor', () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    let count = 0
    const editor = createShapeEditor(graph, { tool: 'rectangle', newKey: () => `new${++count}` })
    persistShapes(editor, {
      collection,
      fields: { order: 'rank' },
      create: (edit): Zone => ({
        id: String(edit.key),
        tone: (edit.datum as Zone | undefined)?.tone ?? 'drawn',
        geometry: edit.geometry,
      }),
    })
    drag(graph, [0, 0], [40, 30])
    expect(collection.get('new1')).toMatchObject({
      tone: 'drawn',
      geometry: { x: 0, y: 0, width: 40, height: 30 },
    })
    editor.setTool('select')
    editor.duplicate(['box'])
    expect(collection.get('new2')).toMatchObject({
      tone: 'warm',
      geometry: { x: -234, y: -184, width: 100, height: 100 },
    })
    dom.flushFrames()
    editor.raise(['tri'])
    expect(collection.get('tri')).toMatchObject({ rank: 1 })
    dom.flushFrames()
    editor.undo()
    dom.flushFrames()
    expect(collection.get('tri')).toMatchObject({ rank: 0 })
    graph.destroy()
  })

  it('inserts a removed row again on undo, without create', () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph, { tool: 'rectangle' })
    persistShapes(editor, { collection })
    drag(graph, [0, 0], [40, 30])
    expect(collection.size).toBe(2)
    editor.remove(['tri'])
    dom.flushFrames()
    expect(collection.has('tri')).toBe(false)
    editor.undo()
    dom.flushFrames()
    expect(collection.get('tri')).toMatchObject(start[1] as Zone)
    graph.destroy()
  })

  it('types the mark name from the marks of the editor', () => {
    const collection = zoneCollection()
    const typed = {} as ShapeEditor<ShapeMark<Zone, 'zones'>>
    const check = () => {
      persistShapes(typed, { collection, mark: 'zones' })
      // @ts-expect-error
      persistShapes(typed, { collection, mark: 'other' })
    }
    expect(check).toBeTypeOf('function')
  })

  it('refuses what it cannot use', () => {
    const collection = zoneCollection()
    const graph = mount(collection)
    const editor = createShapeEditor(graph)
    // @ts-expect-error
    expect(() => persistShapes(editor, { collection, pendingState: 'other' })).toThrow(
      'pendingState "other"',
    )
    expect(() => persistShapes(editor, { collection, live: -1 })).toThrow(RangeError)
    expect(() => persistShapes({} as ShapeEditor, { collection })).toThrow(
      'persistShapes: needs an editor made by createShapeEditor',
    )
    graph.destroy()
  })
})
