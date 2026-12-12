export const slotIndices: unique symbol = Symbol('slots')

export interface SlotIndexed {
  readonly [slotIndices]?: Uint32Array | undefined
}

export function slotsOf(graph: object): Uint32Array | undefined {
  return (graph as SlotIndexed)[slotIndices]
}

export function slotOf(slots: Uint32Array | undefined, index: number): number {
  return slots ? (slots[index] ?? index) : index
}
