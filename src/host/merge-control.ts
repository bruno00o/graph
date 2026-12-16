import type { GraphModel } from '../core/graph-model'
import { type StringCheck, stringCheck } from '../core/key-list'
import type { Projection } from '../core/projection'
import type { Key } from '../types'
import { requestMemory, sameList } from './element-keys'
import type { Emitter, GraphMergeEvent } from './events'
import type { GraphMerges, GraphState } from './graph-instance'
import { isolated } from './isolate'
import { PendingRequests } from './requests'

export const noMembers: readonly Key[] = Object.freeze([])

export interface MergeSource {
  readonly controlled: boolean
  readonly model: GraphModel
  readonly projection: Projection
  readonly emitter: Emitter
  state(): GraphState
  patch(next: Partial<GraphState>): void
  prepare(): void
  request(flush: boolean): void
}

export class MergeControl {
  readonly #asks = new PendingRequests<readonly string[]>(sameList, requestMemory)
  #listener: ((event: GraphMergeEvent) => void) | undefined
  readonly #source: MergeSource
  readonly check: StringCheck = stringCheck()

  constructor(source: MergeSource, listener: ((event: GraphMergeEvent) => void) | undefined) {
    this.#source = source
    this.#listener = isolated(listener)
  }

  listen(listener: ((event: GraphMergeEvent) => void) | undefined): void {
    this.#listener = isolated(listener)
  }

  apply(next: Iterable<string>): void {
    const opened = [...new Set(next)]
    if (sameList(this.#source.state().openMerges, opened)) return
    this.#source.projection.setOpened(opened)
    this.#source.patch({ openMerges: opened })
    this.#source.emitter.emit('mergechange', { openMerges: opened })
    this.#source.request(true)
  }

  answer(next: Iterable<string>): void {
    const opened = [...new Set(next)]
    this.#asks.answer(opened)
    this.apply(opened)
  }

  base(): readonly string[] {
    return this.#asks.base(this.#source.state().openMerges)
  }

  ask(next: Iterable<string>): void {
    const opened = [...new Set(next)]
    if (!this.#source.controlled) {
      this.apply(opened)
      return
    }
    if (sameList(this.base(), opened)) return
    this.#asks.send(opened)
    this.#listener?.({ openMerges: opened })
  }

  of(key: Key): string | null {
    this.#source.prepare()
    const index = this.#source.model.edge(key)?.index ?? -1
    return this.#source.projection.aggregateIdOf(index)
  }

  members(id: string): readonly Key[] {
    this.#source.prepare()
    return this.#source.projection.aggregateKeysOf(id) ?? noMembers
  }

  toggle(id: string): void {
    const base = this.base()
    this.ask(base.includes(id) ? base.filter((each) => each !== id) : [...base, id])
  }

  api(): GraphMerges {
    const source = this.#source
    const prepare = () => source.prepare()
    return {
      opened: () => source.state().openMerges,
      isOpen: (id) => source.state().openMerges.includes(id),
      open: (ids) => {
        this.check(ids, 'merges.open')
        prepare()
        this.ask([...this.base(), ...ids])
      },
      close: (ids) => {
        this.check(ids, 'merges.close')
        prepare()
        const gone = new Set(ids)
        this.ask(this.base().filter((id) => !gone.has(id)))
      },
      toggle: (id) => {
        prepare()
        this.toggle(id)
      },
      set: (ids) => {
        this.check(ids, 'merges.set')
        prepare()
        this.ask(ids)
      },
      of: (key) => this.of(key),
      members: (id) => this.members(id),
    }
  }
}
