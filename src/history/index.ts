import { guardedAccessor } from '../core/guarded'
import {
  type HistoryHost,
  type HistoryMarkOptions,
  type HistoryTrack,
  registerHistoryEngine,
} from '../core/history'
import { isLiveSource } from '../core/live-source'
import { toTime } from '../core/time-range'
import { dev } from '../dev'
import type {
  Accessor,
  GraphData,
  HistoryEntry,
  HistoryInto,
  HistorySource,
  HistoryValues,
  HistoryValuesFor,
  KeyChannel,
  LiveSource,
  TimeInstant,
} from '../types'
import type { HistoryIndex } from './index-store'
import { presentTime } from './presence'
import { Scales } from './scales'
import { type EntryReader, readEntries, Track } from './track'

export type { HistoryEntry, HistoryInto, HistorySource, HistoryValues, HistoryValuesFor }

/** Field of `T` whose values are moments, in milliseconds or as `Date`. */
export type TimeFieldOf<T> = {
  [K in keyof T]-?: T[K] extends TimeInstant | null | undefined ? K : never
}[keyof T]

/**
 * Options of `historyFrom`: how to read the key, the moment and the values of an entry. `V` is the
 * type of the values.
 */
export interface HistoryFromOptions<T, V = unknown> {
  /**
   * Field or function that gives the key of the node, edge or shape an entry changes.
   * @default 'key'
   */
  readonly key?: KeyChannel<T> | undefined
  /**
   * Field or function that gives the moment of an entry, in milliseconds or as a `Date`. An entry
   * without a valid moment is ignored, with a warning in development.
   * @default 'time'
   */
  readonly time?: TimeFieldOf<T> | Accessor<T, TimeInstant | null | undefined> | undefined
  /**
   * Field of the entry that holds its values, or a function that gives them: the fields the element
   * takes from the moment of the entry on. An entry whose values are not an object is ignored.
   * @default 'values'
   */
  readonly values?: keyof T | Accessor<T, V> | undefined
  /**
   * Field or function that tells whether the element is there from the moment of the entry on:
   * `true` or `false` turn the journal into periods of presence, combined with the `time` of the
   * mark, and any other value says nothing. The first `false` of an element means it was there
   * before, the first `true` that it was not. An entry with a presence needs no values.
   * @default 'present'
   */
  readonly present?: keyof T | Accessor<T, boolean | null | undefined> | undefined
  /**
   * Field of the items that holds an object, for values that go into that object instead of the
   * items themselves: with `'data'`, an entry `{ status: 'on' }` sets `data.status`. Each element
   * then reads a copy of its item with a copy of that object. An item without an object in that
   * field gets a new one. Defaults to the items themselves.
   */
  readonly into?: string | undefined
  /**
   * Field of the entry that holds the values its element had just before the change, or a function
   * that gives them. The element then starts from its item with each field taken back to its value
   * before the first entry that changes it, and its entries apply from there: an item that holds
   * the latest state shows the earlier ones. A field whose first change gives no value before keeps
   * the value of the item. Defaults to none: until its first entry, an element reads its item.
   */
  readonly before?: keyof T | Accessor<T, V | null | undefined> | undefined
}

type BeforeFieldOf<T, V> = {
  [K in keyof T]-?: T[K] extends V | null | undefined ? K : never
}[keyof T]

type ValuesInto<I extends string | undefined, V> = [I] extends [string] ? HistoryInto<I, V> : V

/** Values of a history whose entries only give a presence: no field. */
export type NoValues = { readonly [K in never]?: never }

interface LooseOptions {
  readonly key?: unknown
  readonly time?: unknown
  readonly values?: unknown
  readonly present?: unknown
  readonly into?: unknown
  readonly before?: unknown
}

class History {
  readonly #data: GraphData<unknown>
  readonly #reader: EntryReader
  #index: HistoryIndex | null = null
  #warned = false

  constructor(data: GraphData<unknown>, options: LooseOptions) {
    this.#data = data
    const key = guardedAccessor<unknown, unknown>((options.key as string | undefined) ?? 'key')
    const time = guardedAccessor<unknown, unknown>((options.time as string | undefined) ?? 'time')
    const values = guardedAccessor<unknown, unknown>(
      (options.values as string | Accessor<unknown, unknown> | undefined) ?? 'values',
    )
    const present = guardedAccessor<unknown, unknown>(
      (options.present as string | Accessor<unknown, unknown> | undefined) ?? 'present',
    )
    const into = options.into
    if (into !== undefined && (typeof into !== 'string' || into === '')) {
      throw new TypeError('historyFrom: into must be the name of a field')
    }
    const before =
      options.before === undefined
        ? null
        : guardedAccessor<unknown, unknown>(options.before as string | Accessor<unknown, unknown>)
    this.#reader = {
      key,
      time: (entry) => toTime(time(entry)),
      values,
      present,
      into: into ?? null,
      before,
      skipped: (count) => {
        if (!dev || this.#warned) return
        this.#warned = true
        console.warn(
          `graph: history ignored ${count} entr${count === 1 ? 'y' : 'ies'} without a key, a valid time, or values or a presence`,
        )
      },
    }
  }

  scales(): Scales {
    return new Scales()
  }

  time(read: ((datum: unknown) => unknown) | null): (datum: unknown) => unknown {
    return presentTime(read)
  }

  track(options: HistoryMarkOptions, current: HistoryTrack | null, host: HistoryHost): Track {
    const guard: string[] = []
    const { key, time } = options
    if (key === undefined) guard.push('id')
    else if (typeof key === 'string') guard.push(key)
    if (typeof time === 'string') guard.push(time)
    if (current instanceof Track && current.fits(this, guard)) return current
    const data = this.#data
    if (isLiveSource(data)) return new Track(this, null, data, this.#reader, host, guard)
    this.#index ??= readEntries(this.#reader, data)
    return new Track(this, this.#index, null, this.#reader, host, guard)
  }
}

/**
 * History of a mark read from a live source of entries, each already a `HistoryEntry`. Pass it to
 * the `history` option of `nodes()`, `edges()` or `shapes()`.
 */
export function historyFrom<V, I extends string | undefined = undefined>(
  data: LiveSource<HistoryEntry<V>>,
  options?: HistoryFromOptions<HistoryEntry<V>, V> & {
    readonly values?: 'values' | undefined
    readonly before?: 'before' | undefined
    readonly into?: I
  },
): HistorySource<ValuesInto<NoInfer<I>, V>>
/**
 * History of a mark read from entries, each already a `HistoryEntry`. Pass it to the `history`
 * option of `nodes()`, `edges()` or `shapes()`.
 */
export function historyFrom<V, I extends string | undefined = undefined>(
  data: Iterable<HistoryEntry<V>>,
  options?: HistoryFromOptions<HistoryEntry<V>, V> & {
    readonly values?: 'values' | undefined
    readonly before?: 'before' | undefined
    readonly into?: I
  },
): HistorySource<ValuesInto<NoInfer<I>, V>>
/** History of a mark read from a live source of entries whose values a function gives. */
export function historyFrom<T, V, I extends string | undefined = undefined>(
  data: LiveSource<T>,
  options: HistoryFromOptions<NoInfer<T>, V> & {
    readonly values: Accessor<NoInfer<T>, V>
    readonly before?:
      | BeforeFieldOf<NoInfer<T>, NoInfer<V>>
      | Accessor<NoInfer<T>, NoInfer<V> | null | undefined>
      | undefined
    readonly into?: I
  },
): HistorySource<ValuesInto<NoInfer<I>, V>>
/** History of a mark read from entries whose values a function gives. */
export function historyFrom<T, V, I extends string | undefined = undefined>(
  data: Iterable<T>,
  options: HistoryFromOptions<NoInfer<T>, V> & {
    readonly values: Accessor<NoInfer<T>, V>
    readonly before?:
      | BeforeFieldOf<NoInfer<T>, NoInfer<V>>
      | Accessor<NoInfer<T>, NoInfer<V> | null | undefined>
      | undefined
    readonly into?: I
  },
): HistorySource<ValuesInto<NoInfer<I>, V>>
/** History of a mark read from a live source of entries whose values are in one field. */
export function historyFrom<T, F extends keyof T, I extends string | undefined = undefined>(
  data: LiveSource<T>,
  options: HistoryFromOptions<NoInfer<T>> & {
    readonly values: F
    readonly before?:
      | BeforeFieldOf<NoInfer<T>, NonNullable<T[F]>>
      | Accessor<NoInfer<T>, NonNullable<T[F]> | null | undefined>
      | undefined
    readonly into?: I
  },
): HistorySource<ValuesInto<NoInfer<I>, NonNullable<T[F]>>>
/** History of a mark read from entries whose values are in one field. */
export function historyFrom<T, F extends keyof T, I extends string | undefined = undefined>(
  data: Iterable<T>,
  options: HistoryFromOptions<NoInfer<T>> & {
    readonly values: F
    readonly before?:
      | BeforeFieldOf<NoInfer<T>, NonNullable<T[F]>>
      | Accessor<NoInfer<T>, NonNullable<T[F]> | null | undefined>
      | undefined
    readonly into?: I
  },
): HistorySource<ValuesInto<NoInfer<I>, NonNullable<T[F]>>>
/** History of a mark read from a live source of entries that only tell when elements are there. */
export function historyFrom<T>(
  data: LiveSource<T>,
  options: HistoryFromOptions<NoInfer<T>, never> & {
    readonly present: keyof T | Accessor<NoInfer<T>, boolean | null | undefined>
    readonly values?: undefined
    readonly before?: undefined
  },
): HistorySource<NoValues>
/** History of a mark read from entries that only tell when elements are there. */
export function historyFrom<T>(
  data: Iterable<T>,
  options: HistoryFromOptions<NoInfer<T>, never> & {
    readonly present: keyof T | Accessor<NoInfer<T>, boolean | null | undefined>
    readonly values?: undefined
    readonly before?: undefined
  },
): HistorySource<NoValues>
export function historyFrom(
  data: GraphData<unknown>,
  options: LooseOptions = {},
): HistorySource<unknown> {
  const history = new History(data, options)
  registerHistoryEngine(history, history)
  return Object.freeze(history) as unknown as HistorySource<unknown>
}
