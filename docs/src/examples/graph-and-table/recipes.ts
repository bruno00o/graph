export type Kind = 'recipe' | 'ingredient'

export interface Item {
  readonly id: string
  readonly name: string
  readonly kind: Kind
  readonly links: number
}

export interface Link {
  readonly id: string
  readonly recipe: string
  readonly ingredient: string
}

const recipes: Readonly<Record<string, readonly string[]>> = {
  'Apple pie': ['Apples', 'Butter', 'Cinnamon', 'Flour', 'Sugar'],
  Bread: ['Flour', 'Salt', 'Water', 'Yeast'],
  Brownies: ['Butter', 'Chocolate', 'Eggs', 'Flour', 'Sugar'],
  'Carrot cake': ['Carrots', 'Cinnamon', 'Eggs', 'Flour', 'Sugar', 'Walnuts'],
  'Carrot soup': ['Carrots', 'Cream', 'Ginger', 'Onions'],
  Crepes: ['Butter', 'Eggs', 'Flour', 'Milk'],
  Falafel: ['Chickpeas', 'Cumin', 'Garlic', 'Onions', 'Parsley'],
  'Fried rice': ['Eggs', 'Ginger', 'Peas', 'Rice', 'Soy sauce'],
  Gnocchi: ['Eggs', 'Flour', 'Potatoes'],
  Gratin: ['Cheese', 'Cream', 'Garlic', 'Potatoes'],
  Guacamole: ['Avocados', 'Cilantro', 'Lemons', 'Onions'],
  Hummus: ['Chickpeas', 'Cumin', 'Garlic', 'Lemons', 'Olive oil'],
  'Lemon tart': ['Butter', 'Eggs', 'Flour', 'Lemons', 'Sugar'],
  'Lentil stew': ['Carrots', 'Cumin', 'Lentils', 'Onions', 'Tomatoes'],
  Minestrone: ['Beans', 'Carrots', 'Onions', 'Pasta', 'Tomatoes'],
  'Mushroom risotto': ['Cheese', 'Mushrooms', 'Onions', 'Rice'],
  'Onion soup': ['Butter', 'Cheese', 'Onions', 'Thyme'],
  Pesto: ['Basil', 'Cheese', 'Garlic', 'Olive oil', 'Pine nuts'],
  Pizza: ['Basil', 'Cheese', 'Flour', 'Tomatoes', 'Yeast'],
  Quiche: ['Cheese', 'Cream', 'Eggs', 'Flour', 'Leeks'],
  Ratatouille: ['Eggplants', 'Garlic', 'Olive oil', 'Tomatoes', 'Zucchini'],
  'Rice pudding': ['Milk', 'Rice', 'Sugar', 'Vanilla'],
}

export const links: Link[] = Object.entries(recipes).flatMap(([recipe, ingredients]) =>
  ingredients.map((ingredient) => ({ id: `${recipe}, ${ingredient}`, recipe, ingredient })),
)

const count = (name: string) =>
  links.filter((link) => link.recipe === name || link.ingredient === name).length

const item = (name: string, kind: Kind): Item => ({ id: name, name, kind, links: count(name) })

export const items: Item[] = [
  ...Object.keys(recipes).map((name) => item(name, 'recipe')),
  ...[...new Set(Object.values(recipes).flat())].map((name) => item(name, 'ingredient')),
]
