const numbers = new Intl.NumberFormat('en-US')

const plural = (count: number, one: string, many: string) =>
  `${numbers.format(count)} ${count === 1 ? one : many}`

export const messages = {
  graphLabel: (recipes: number, chapters: number) =>
    `Cookbook of ${numbers.format(recipes)} recipes in ${numbers.format(chapters)} chapters`,
  chapter: (name: string, recipes: number) => `${name}, ${numbers.format(recipes)}`,
  recipes: (count: number) => plural(count, 'recipe', 'recipes'),
  inside: (name: string) => `Recipes of the chapter ${name}, and the chapters they are linked to`,
  outside: (name: string, links: number) => `${name}, ${plural(links, 'link', 'links')}`,
  open: 'Open the chapter',
} as const
