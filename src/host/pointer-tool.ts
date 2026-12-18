import type { PinchControl, PinchFlags } from '../core/tilt-engine'
import type { Point, View } from '../types'
import type { GraphTarget } from './events'

export interface ToolPointer {
  readonly event: PointerEvent
  readonly point: Point
  readonly hit: GraphTarget | null
}

export interface PointerTool {
  down(pointer: ToolPointer): boolean
  move(pointer: ToolPointer): void
  up(pointer: ToolPointer, cancelled: boolean): boolean
  cursor(pointer: ToolPointer): string | null
  doubleClick?(): boolean
  key(event: KeyboardEvent): boolean
  pinch?(view: View, flags: PinchFlags, points: ReadonlyMap<number, Point>): PinchControl | null
}
