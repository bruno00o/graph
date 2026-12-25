export function activeAround(node: Node): Element | null {
  return (node.getRootNode() as Partial<DocumentOrShadowRoot>).activeElement ?? null
}

export function eventOrigin(event: Event): EventTarget | null {
  return event.composedPath()[0] ?? event.target
}

export function crosses(event: Event, element: Element): boolean {
  return event.composedPath().includes(element)
}
