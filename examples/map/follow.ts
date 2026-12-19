import type { Place, Route } from './places'

export interface Followed {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly over: readonly string[]
}

function place(id: string, label: string, longitude: number, latitude: number): Place {
  return { id, label, group: 'g', weight: 40, longitude, latitude, site: id }
}

export function createFollow(): {
  readonly places: Place[]
  readonly routes: Route[]
  readonly followed: Followed[]
} {
  const places = [
    place('paris', 'Paris', 2.35, 48.86),
    place('rome', 'Rome', 12.5, 41.9),
    place('athens', 'Athens', 23.73, 37.98),
    place('tokyo', 'Tokyo', 139.69, 35.69),
    place('honolulu', 'Honolulu', -157.86, 21.31),
    place('la', 'Los Angeles', -118.24, 34.05),
    place('suva', 'Suva', 178.44, -18.14),
    place('apia', 'Apia', -171.76, -13.83),
  ]
  const routes: Route[] = [
    { id: 'paris-rome', from: 'paris', to: 'rome', far: false },
    { id: 'rome-athens', from: 'rome', to: 'athens', far: false },
    { id: 'tokyo-honolulu', from: 'tokyo', to: 'honolulu', far: true },
    { id: 'honolulu-la', from: 'honolulu', to: 'la', far: false },
    { id: 'suva-apia', from: 'suva', to: 'apia', far: false },
    { id: 'apia-honolulu', from: 'apia', to: 'honolulu', far: false },
  ]
  const followed: Followed[] = [
    { id: 'paris-athens', from: 'paris', to: 'athens', over: ['paris-rome', 'rome-athens'] },
    { id: 'tokyo-la', from: 'tokyo', to: 'la', over: ['tokyo-honolulu', 'honolulu-la'] },
    { id: 'la-tokyo', from: 'la', to: 'tokyo', over: ['honolulu-la', 'tokyo-honolulu'] },
    { id: 'suva-honolulu', from: 'suva', to: 'honolulu', over: ['suva-apia', 'apia-honolulu'] },
  ]
  return { places, routes, followed }
}
