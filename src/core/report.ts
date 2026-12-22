import { inNode } from './chain'

export function report(error: unknown): void {
  const scope = globalThis as { reportError?: (error: unknown) => void }
  if (typeof scope.reportError === 'function') {
    scope.reportError(error)
    return
  }
  setTimeout(() => {
    throw error
  })
}

export function reportReading(error: unknown): void {
  const scope = globalThis as { reportError?: (error: unknown) => void }
  if ((inNode() && !('document' in scope)) || typeof scope.reportError !== 'function') {
    console.error(error)
    return
  }
  scope.reportError(error)
}
