export interface Item {
  readonly id: string
  readonly label: string
  readonly branch: number
}

export interface Link {
  readonly id: string
  readonly parent: string
  readonly child: string
}

type Branch = readonly [label: string, children?: readonly Branch[]]

const catalog: Branch = [
  'Catalog',
  [
    [
      'Books',
      [
        ['Novels', [['Crime'], ['Adventure'], ['Historical']]],
        ['Essays', [['History'], ['Science']]],
        ['Children', [['Picture books'], ['Tales'], ['First readers']]],
      ],
    ],
    ['Music', [['Classical', [['Operas'], ['Symphonies']]], ['Jazz'], ['Songs']]],
    [
      'Films',
      [
        ['Dramas'],
        ['Comedies', [['Silent'], ['Musicals']]],
        ['Documentaries', [['Nature'], ['Travel'], ['Portraits']]],
      ],
    ],
    ['Maps', [['Roads'], ['Sea', [['Coasts'], ['Harbors']]]]],
    ['Games'],
  ],
]

export const items: Item[] = []
export const links: Link[] = []

function add([label, children = []]: Branch, parent: string | null, branch: number): void {
  const id = `n${items.length}`
  items.push({ id, label, branch })
  if (parent !== null) links.push({ id: `${parent}-${id}`, parent, child: id })
  children.forEach((child, at) => {
    add(child, id, branch === 0 ? at + 1 : branch)
  })
}

add(catalog, null, 0)
