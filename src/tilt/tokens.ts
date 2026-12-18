export type PlaneToken = 'plane-fill' | 'plane-stroke'

export const lightPlaneTokens: Readonly<Record<PlaneToken, string>> = {
  'plane-fill': '#6e8d8b1a',
  'plane-stroke': '#6e8d8b',
}

export const darkPlaneTokens: Readonly<Record<PlaneToken, string>> = {
  'plane-fill': '#5d7b7b1f',
  'plane-stroke': '#5d7b7b',
}

export function planeColor(token: PlaneToken): string {
  return `var(--graph-${token}, ${lightPlaneTokens[token]})`
}
