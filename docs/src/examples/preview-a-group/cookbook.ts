export interface Item {
  readonly id: string
  readonly name: string
  readonly chapter: string
  readonly parent: string | null
}

export interface Use {
  readonly id: string
  readonly recipe: string
  readonly uses: string
}

const book: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  Basics: {
    'Choux pastry': [],
    'Fresh pasta': [],
    'Pastry cream': [],
    'Pie crust': [],
    'Pizza dough': [],
    'Puff pastry': [],
    'Vegetable stock': [],
  },
  Breads: {
    Baguette: [],
    Brioche: [],
    'Cinnamon rolls': ['Brioche', 'Pastry cream'],
    Croissants: ['Puff pastry'],
    Croutons: ['Baguette'],
    Focaccia: ['Pizza dough'],
    'French toast': ['Brioche', 'Caramel'],
    'Garlic bread': ['Baguette', 'Pesto'],
  },
  Desserts: {
    'Apple pie': ['Ice cream', 'Pie crust'],
    'Baked Alaska': ['Fruit coulis', 'Ice cream', 'Sponge cake'],
    Crepes: ['Caramel', 'Chocolate sauce', 'Ice cream'],
    Eclairs: ['Choux pastry', 'Pastry cream'],
    'Ice cream': [],
    'Layer cake': ['Pastry cream', 'Sponge cake'],
    'Lemon tart': ['Pie crust'],
    Profiteroles: ['Chocolate sauce', 'Choux pastry', 'Ice cream'],
    'Sponge cake': [],
  },
  Drinks: {
    'Caramel latte': ['Caramel'],
    'Hot chocolate': ['Chocolate sauce'],
    Lemonade: [],
    Milkshake: ['Chocolate sauce', 'Ice cream'],
    'Peach lemonade': ['Fruit coulis', 'Lemonade'],
    Smoothie: ['Fruit coulis'],
  },
  Mains: {
    Arancini: ['Risotto', 'Tomato sauce'],
    'Fish cakes': ['Potato salad', 'Tartar sauce'],
    Gnocchi: ['Pesto', 'Tomato sauce'],
    Lasagna: ['Bechamel', 'Fresh pasta', 'Tomato sauce'],
    Moussaka: ['Bechamel', 'Tomato sauce'],
    Pizza: ['Pizza dough', 'Tomato sauce'],
    Quiche: ['Green salad', 'Pie crust'],
    Ravioli: ['Fresh pasta', 'Tomato sauce'],
    Risotto: ['Vegetable stock'],
    'Vegetable pie': ['Bechamel', 'Puff pastry'],
  },
  Salads: {
    'Caesar salad': ['Croutons', 'Mayonnaise'],
    Coleslaw: ['Mayonnaise'],
    'Green salad': ['Vinaigrette'],
    'Lentil salad': ['Vinaigrette'],
    'Pasta salad': ['Fresh pasta', 'Pesto'],
    'Potato salad': ['Mayonnaise'],
    'Tomato salad': ['Vinaigrette'],
  },
  Sauces: {
    Bechamel: [],
    Caramel: [],
    'Cheese sauce': ['Bechamel'],
    'Chocolate sauce': [],
    'Fruit coulis': [],
    Mayonnaise: [],
    Pesto: [],
    'Tartar sauce': ['Mayonnaise'],
    'Tomato sauce': [],
    Vinaigrette: [],
  },
  Soups: {
    'Carrot soup': ['Vegetable stock'],
    Gazpacho: ['Croutons'],
    'Leek soup': ['Vegetable stock'],
    Minestrone: ['Fresh pasta', 'Pesto', 'Vegetable stock'],
    'Noodle soup': ['Fresh pasta', 'Vegetable stock'],
    'Onion soup': ['Cheese sauce', 'Croutons', 'Vegetable stock'],
    'Pumpkin soup': ['Croutons', 'Vegetable stock'],
    Vichyssoise: ['Leek soup'],
  },
}

export const chapters: string[] = Object.keys(book)

export const items: Item[] = Object.entries(book).flatMap(([chapter, recipes]) => [
  { id: chapter, name: chapter, chapter, parent: null },
  ...Object.keys(recipes).map((name) => ({ id: name, name, chapter, parent: chapter })),
])

export const links: Use[] = Object.values(book).flatMap((recipes) =>
  Object.entries(recipes).flatMap(([recipe, used]) =>
    used.map((uses) => ({ id: `${recipe}, ${uses}`, recipe, uses })),
  ),
)
