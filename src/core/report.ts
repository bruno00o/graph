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
