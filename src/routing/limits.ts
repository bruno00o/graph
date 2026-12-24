export const defaultRadius = 6

const defaultMaxEdges = 50_000
const maxLimit = 2 ** 31

export function finiteOr(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  return value !== undefined && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback
}

export function edgeLimit(value: number | undefined): number {
  if (value === Number.POSITIVE_INFINITY) return maxLimit
  return Math.max(0, Math.floor(finiteOr(value, defaultMaxEdges, 0, maxLimit)))
}
