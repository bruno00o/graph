export interface Place {
  readonly id: string
  readonly name: string
  readonly kind: 'animals' | 'visitors'
  readonly x: number
  readonly y: number
}

export interface Path {
  readonly id: string
  readonly from: string
  readonly to: string
}

export const places: Place[] = [
  { id: 'lions', name: 'Lions', kind: 'animals', x: 0, y: 0 },
  { id: 'giraffes', name: 'Giraffes', kind: 'animals', x: 130, y: -20 },
  { id: 'elephants', name: 'Elephants', kind: 'animals', x: 255, y: 10 },
  { id: 'reptiles', name: 'Reptiles', kind: 'animals', x: -30, y: 140 },
  { id: 'flamingos', name: 'Flamingos', kind: 'animals', x: 100, y: 125 },
  { id: 'aviary', name: 'Aviary', kind: 'animals', x: 225, y: 150 },
  { id: 'penguins', name: 'Penguins', kind: 'animals', x: 360, y: 60 },
  { id: 'cafe', name: 'Café', kind: 'visitors', x: 45, y: 275 },
  { id: 'monkeys', name: 'Monkeys', kind: 'animals', x: 165, y: 260 },
  { id: 'playground', name: 'Playground', kind: 'visitors', x: 262, y: 300 },
  { id: 'entrance', name: 'Entrance', kind: 'visitors', x: 100, y: 400 },
]

const path = (from: string, to: string): Path => ({ id: `${from}, ${to}`, from, to })

export const paths: Path[] = [
  path('entrance', 'cafe'),
  path('entrance', 'monkeys'),
  path('cafe', 'reptiles'),
  path('cafe', 'flamingos'),
  path('reptiles', 'lions'),
  path('lions', 'giraffes'),
  path('giraffes', 'flamingos'),
  path('giraffes', 'elephants'),
  path('elephants', 'aviary'),
  path('elephants', 'penguins'),
  path('aviary', 'flamingos'),
  path('aviary', 'penguins'),
  path('aviary', 'monkeys'),
  path('monkeys', 'playground'),
]
