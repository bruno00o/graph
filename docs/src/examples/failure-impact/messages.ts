function count(value: number, one: string, other: string): string {
  return `${value} ${value === 1 ? one : other}`
}

export const messages = {
  kinds: {
    dish: 'Dish',
    ingredient: 'Ingredient',
    tool: 'Tool',
    place: 'Place',
  } satisfies Record<'dish' | 'ingredient' | 'tool' | 'place', string>,
  layers: {
    recipes: 'Recipes, made with preparations',
    preparations: 'Preparations, made with ingredients',
    ingredients: 'Ingredients',
  } satisfies Record<'recipes' | 'preparations' | 'ingredients', string>,
  layerShort: {
    recipes: 'Recipes',
    preparations: 'Preparations',
    ingredients: 'Ingredients',
  } satisfies Record<'recipes' | 'preparations' | 'ingredients', string>,
  items: {
    pantry: 'Pantry',
    fridge: 'Fridge',
    cupboard: 'Cupboard',
    worktop: 'Worktop',
    cooker: 'Cooker',
    table: 'Table',
    light: 'Light meals',
    mains: 'Mains',
    eggs: 'Eggs',
    butter: 'Butter',
    flour: 'Flour',
    tomatoes: 'Tomatoes',
    bowl: 'Bowl',
    board: 'Board',
    pan: 'Pan',
    oven: 'Oven',
    soup: 'Soup',
    pancakes: 'Pancakes',
    pizza: 'Pizza',
    quiche: 'Quiche',
  },
  preparations: {
    dough: 'Dough',
    filling: 'Egg filling',
    batter: 'Batter',
    chopped: 'Chopped tomatoes',
    sauce: 'Tomato sauce',
  },
  quantities: {
    eggs: { stock: '12', used: '7' },
    butter: { stock: '250 g', used: '200 g' },
    flour: { stock: '1 kg', used: '650 g' },
    tomatoes: { stock: '2 kg', used: '1.5 kg' },
    dough: { made: '600 g', used: '500 g' },
    filling: { made: '400 g', used: '400 g' },
    batter: { made: '500 g', used: '450 g' },
    chopped: { made: '1.5 kg', used: '1.4 kg' },
    sauce: { made: '300 g', used: '200 g' },
  },
  graphLabel: (nodes: number, edges: number) =>
    `Graph of ${count(nodes, 'node', 'nodes')} and ${count(edges, 'edge', 'edges')} in three layers`,
  hint: 'Click a line to light what it is made with and what is made with it. Switch to Remove, then click a thick ingredient line. Double-click a merged line to open its preparations.',
  mode: (removing: boolean) => (removing ? 'Mode: Remove' : 'Mode: Inspect'),
  restore: 'Restore',
  recipe: (name: string, preparations: number) =>
    `${name}: made with ${count(preparations, 'preparation', 'preparations')}`,
  preparation: (name: string, ingredients: number, recipes: number) =>
    `${name}: made with ${count(ingredients, 'ingredient', 'ingredients')}, used in ${count(recipes, 'recipe', 'recipes')}`,
  ingredient: (name: string, stock: string, used: string, preparations: number) =>
    `${name}: ${stock} in stock, ${used} used in ${count(preparations, 'preparation', 'preparations')}`,
  impactTitle: 'What breaks',
  impactEmpty: 'Nothing removed yet. Switch to Remove and click an ingredient line.',
  impactSummary: (ingredients: number, preparations: number, recipes: number) =>
    `${count(ingredients, 'ingredient', 'ingredients')} removed, ${count(preparations, 'preparation', 'preparations')} and ${count(recipes, 'recipe', 'recipes')} lost`,
  impactRecipes: 'Recipes lost',
  merged: (names: readonly string[]) => names.join(' + '),
  impactMerged: (name: string, partial: string) => `${name}: ${partial}`,
  lostOf: (lost: number, total: number) => `${lost} of ${total} lost`,
} as const
