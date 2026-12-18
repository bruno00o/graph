import type { GridInput } from '../core/background-grid'
import type { BridgeSet } from '../core/bridges'
import type { EdgePaths } from '../core/edge-paths'
import type { GlobeCamera } from '../core/globe'
import type { HullShape } from '../core/hull-layer'
import type { LayerFilter } from '../core/mark-layers'
import type { Positions } from '../core/positions'
import type { Scene, SceneDirty } from '../core/scene'
import type { StateBuffers } from '../core/state-buffers'
import type { TiltFrame as CoreTiltFrame, TiltLayout } from '../core/tilt-engine'
import type { TimeFilter } from '../core/time-range'
import type { ResolvedTheme } from '../dom/theme'
import type { View } from '../types'

export type { GridInput }

export interface HullInput {
  readonly data: ArrayBuffer
  readonly count: number
  readonly version: number
  readonly shapes?: readonly HullShape[]
  readonly labelVersion?: number
}

export interface RenderInput {
  readonly scene: Scene
  readonly dirty: SceneDirty
  readonly positions: Positions
  readonly positionsChanged: boolean
  readonly states: StateBuffers
  readonly full: boolean
  readonly grid?: GridInput | null
  readonly hulls?: HullInput | null
  readonly containers?: ContainerFrame | undefined
  readonly bundles?: EdgePaths | null
  readonly bridges?: BridgeSet | null
}

export interface ContainerFrame {
  readonly boxes: Float32Array
  readonly order: Uint32Array
  readonly count: number
  readonly version: number
}

export interface LensFrame {
  readonly x: number
  readonly y: number
  readonly radius: number
  readonly view: View
}

export type TiltFrame = CoreTiltFrame

export interface RenderFrame {
  readonly view: View
  readonly width: number
  readonly height: number
  readonly pixelRatio: number
  readonly labels?: LabelArea
  readonly time?: number
  readonly badges?: boolean
  readonly globe?: GlobeCamera | null
  readonly window?: TimeFilter | null
  readonly layers?: LayerFilter | null
  readonly lens?: LensFrame | null
  readonly tilt?: TiltFrame | null
}

export type LabelMode = 'visible' | 'all' | 'none'

export interface LabelArea {
  readonly view: View
  readonly width: number
  readonly height: number
  readonly mode: LabelMode
  readonly globe?: GlobeCamera | null
  readonly tilt?: TiltLayout | null
}

export interface RendererStats {
  readonly nodeLabels: number
  readonly edgeLabels: number
  readonly shapeLabels: number
  readonly labelTime: number
  readonly textureBytes: number
}

export interface RendererLimits {
  readonly drawingBuffer: number
  readonly pathPoints: number
  readonly software: boolean
}

export interface RendererContext {
  lost(): boolean
  restore(): void
  lose(): void
}

export interface Renderer {
  sync(input: RenderInput): void
  setPalette(colors: Uint8Array, count: number): void
  setTheme(theme: ResolvedTheme): void
  render(frame: RenderFrame): number
  reloadFonts?(families: ReadonlySet<string> | null): boolean
  stats?(): RendererStats
  limits?(): RendererLimits
  edgeDensityCap?(zoom: number, filter: TimeFilter | null): number
  ready?(): Promise<void>
  holding?(): boolean
  busy?(): boolean
  suspend?(): RendererContext | null
  destroy(lose?: boolean): void
}
