import type { Kind } from './recipes'

const numbers = new Intl.NumberFormat('en-US')

export const messages = {
  graphLabel: (recipes: number, ingredients: number) =>
    `Graph of ${numbers.format(recipes)} recipes and the ${numbers.format(ingredients)} ingredients they use`,
  search: 'Search',
  placeholder: 'flour, soup…',
  table: 'Recipes and ingredients',
  shown: (count: number, total: number) =>
    `${numbers.format(count)} of ${numbers.format(total)} shown`,
  none: 'Nothing has this name',
  columns: { name: 'Name', kind: 'Type', links: 'Links' },
  kinds: { recipe: 'Recipe', ingredient: 'Ingredient' } satisfies Record<Kind, string>,
  links: (value: number) => numbers.format(value),
  linked: (name: string, kind: Kind) =>
    kind === 'recipe' ? `${name} is made with` : `${name} is used in`,
  nothingChosen: 'Choose a name to read what it is linked to.',
} as const
