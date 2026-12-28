import { inNode } from './chain'

type Scope = { readonly reportError?: (error: unknown) => void }

function withoutPage(): boolean {
  return inNode() && !('document' in globalThis)
}

export function report(error: unknown): void {
  const scope = globalThis as Scope
  if (withoutPage()) {
    console.error(error)
    return
  }
  if (typeof scope.reportError === 'function') {
    scope.reportError(error)
    return
  }
  setTimeout(() => {
    throw error
  })
}

export function reportReading(error: unknown): void {
  const scope = globalThis as Scope
  if (withoutPage() || typeof scope.reportError !== 'function') {
    console.error(error)
    return
  }
  scope.reportError(error)
}
