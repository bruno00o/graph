import type { Mark, View } from '../types'
import type { EdgeColumns, NodeColumns } from './columns'
import type { GraphChanges, GraphModel } from './graph-model'
import type { AnyIssue } from './issues'
import type { Positions } from './positions'

export interface FollowContext {
  readonly edges: EdgeColumns
  readonly nodes: NodeColumns
  readonly positions: Positions
  readonly zoom: () => number
  readonly boxes: () => Float32Array | null
  readonly heights: () => Float32Array | null
  readonly wrap: () => boolean
  readonly busy: () => boolean
  readonly request: () => void
  readonly quiet: number
  readonly slice: number
  readonly view: () => View
  readonly viewport: () => { readonly width: number; readonly height: number }
}

export interface FollowHost {
  readonly issueVersion: number
  readonly pending: boolean
  setMarks(marks: readonly Mark[]): void
  apply(changes: GraphChanges): void
  changed(scene: GraphChanges): void
  remeasured(): void
  frame(): void
  level(): void
  collectIssues(into: AnyIssue[]): void
  destroy(): void
}

export type FollowFactory = (
  model: GraphModel,
  context: FollowContext,
  marks: readonly Mark[],
) => FollowHost

export const followState: { create: FollowFactory | null; busy: boolean } = {
  create: null,
  busy: false,
}
