export interface ElementSize {
  readonly width: number
  readonly height: number
}

const waiting = new Map<HTMLElement, ElementSize | null>()

export function awaitSize(element: HTMLElement): void {
  waiting.set(element, null)
}

export function forgetSize(element: HTMLElement): void {
  waiting.delete(element)
}

export function takeSize(element: HTMLElement, inFrame: boolean): ElementSize | null {
  if (!waiting.has(element) || !element.isConnected) return null
  if (inFrame && !waiting.get(element)) readTogether()
  const size = (inFrame && waiting.get(element)) || sizeOf(element)
  waiting.delete(element)
  return size.width > 0 && size.height > 0 ? size : null
}

function readTogether(): void {
  for (const element of waiting.keys()) {
    if (element.isConnected) waiting.set(element, sizeOf(element))
  }
}

function sizeOf(element: HTMLElement): ElementSize {
  const { width, height } = element.getBoundingClientRect()
  return {
    width: untransformed(width, element.offsetWidth),
    height: untransformed(height, element.offsetHeight),
  }
}

function untransformed(shown: number, laid: number): number {
  return laid > 0 && Math.abs(shown - laid) >= 1 ? laid : shown
}
