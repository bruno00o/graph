import { random } from '../shared/random'
import { messages } from './messages'

export type Kind = 'dish' | 'ingredient' | 'tool' | 'place'

export interface Item {
  readonly id: string
  readonly label: string
  readonly kind: Kind
  readonly parent: string | null
  readonly x: number
  readonly y: number
}

export interface Recipe {
  readonly id: string
  readonly name: string
  readonly from: string
  readonly to: string
  readonly madeWith: readonly string[]
}

export interface Preparation {
  readonly id: string
  readonly name: string
  readonly from: string
  readonly to: string
  readonly made: string
  readonly used: string
  readonly madeWith: readonly string[]
}

export interface Ingredient {
  readonly id: string
  readonly name: string
  readonly from: string
  readonly to: string
  readonly stock: string
  readonly used: string
}

export interface Kitchen {
  readonly items: Item[]
  readonly recipes: Recipe[]
  readonly preparations: Preparation[]
  readonly ingredients: Ingredient[]
}

const layout = [
  { id: 'pantry', kind: 'place', parent: null, x: -186, y: 330 },
  { id: 'worktop', kind: 'place', parent: null, x: -185, y: -20 },
  { id: 'cooker', kind: 'place', parent: null, x: 186, y: -20 },
  { id: 'table', kind: 'place', parent: null, x: 186, y: 330 },
  { id: 'fridge', kind: 'place', parent: 'pantry', x: -265, y: 330 },
  { id: 'cupboard', kind: 'place', parent: 'pantry', x: -107, y: 330 },
  { id: 'light', kind: 'place', parent: 'table', x: 107, y: 330 },
  { id: 'mains', kind: 'place', parent: 'table', x: 265, y: 330 },
  { id: 'eggs', kind: 'ingredient', parent: 'fridge', x: -296, y: 330 },
  { id: 'butter', kind: 'ingredient', parent: 'fridge', x: -234, y: 330 },
  { id: 'flour', kind: 'ingredient', parent: 'cupboard', x: -138, y: 330 },
  { id: 'tomatoes', kind: 'ingredient', parent: 'cupboard', x: -76, y: 330 },
  { id: 'bowl', kind: 'tool', parent: 'worktop', x: -250, y: -55 },
  { id: 'board', kind: 'tool', parent: 'worktop', x: -120, y: 25 },
  { id: 'pan', kind: 'tool', parent: 'cooker', x: 112, y: 25 },
  { id: 'oven', kind: 'tool', parent: 'cooker', x: 250, y: -55 },
  { id: 'soup', kind: 'dish', parent: 'light', x: 76, y: 330 },
  { id: 'pancakes', kind: 'dish', parent: 'light', x: 138, y: 330 },
  { id: 'pizza', kind: 'dish', parent: 'mains', x: 234, y: 330 },
  { id: 'quiche', kind: 'dish', parent: 'mains', x: 296, y: 330 },
] as const satisfies readonly Omit<Item, 'label'>[]

export function createKitchen(): Kitchen {
  const next = random(23)
  const jitter = () => Math.round((next() - 0.5) * 4)
  const { items: labels, preparations: names, quantities } = messages

  const items: Item[] = layout.map((item) => ({
    ...item,
    label: labels[item.id],
    x: item.x + jitter(),
    y: item.y + jitter(),
  }))

  const ingredients: Ingredient[] = [
    { id: 'use-eggs', name: labels.eggs, from: 'eggs', to: 'bowl', ...quantities.eggs },
    { id: 'use-butter', name: labels.butter, from: 'butter', to: 'bowl', ...quantities.butter },
    { id: 'use-flour', name: labels.flour, from: 'flour', to: 'bowl', ...quantities.flour },
    {
      id: 'use-tomatoes',
      name: labels.tomatoes,
      from: 'tomatoes',
      to: 'board',
      ...quantities.tomatoes,
    },
  ]

  const preparations: Preparation[] = [
    {
      id: 'dough',
      name: names.dough,
      from: 'bowl',
      to: 'oven',
      ...quantities.dough,
      madeWith: ['use-flour', 'use-butter'],
    },
    {
      id: 'filling',
      name: names.filling,
      from: 'bowl',
      to: 'oven',
      ...quantities.filling,
      madeWith: ['use-eggs'],
    },
    {
      id: 'batter',
      name: names.batter,
      from: 'bowl',
      to: 'pan',
      ...quantities.batter,
      madeWith: ['use-flour', 'use-eggs'],
    },
    {
      id: 'chopped',
      name: names.chopped,
      from: 'board',
      to: 'pan',
      ...quantities.chopped,
      madeWith: ['use-tomatoes'],
    },
    {
      id: 'sauce',
      name: names.sauce,
      from: 'pan',
      to: 'oven',
      ...quantities.sauce,
      madeWith: ['use-tomatoes'],
    },
  ]

  const recipes: Recipe[] = [
    { id: 'make-soup', name: labels.soup, from: 'pan', to: 'soup', madeWith: ['chopped'] },
    {
      id: 'make-pancakes',
      name: labels.pancakes,
      from: 'pan',
      to: 'pancakes',
      madeWith: ['batter'],
    },
    {
      id: 'make-pizza',
      name: labels.pizza,
      from: 'oven',
      to: 'pizza',
      madeWith: ['dough', 'sauce'],
    },
    {
      id: 'make-quiche',
      name: labels.quiche,
      from: 'oven',
      to: 'quiche',
      madeWith: ['dough', 'filling'],
    },
  ]

  return { items, recipes, preparations, ingredients }
}
