import {
  defineGraph,
  edges,
  type GraphInstance,
  type Key,
  mountGraph,
  nodes,
} from '@bruno00o/graph'
import '../shared/overlays.css'
import { createKitchen } from './data'
import './failure-impact.css'
import { messages } from './messages'

const kitchen = createKitchen()
const edgeTotal = kitchen.recipes.length + kitchen.preparations.length + kitchen.ingredients.length
const recipeIds = new Set<Key>(kitchen.recipes.map((recipe) => recipe.id))
const preparationIds = new Set<Key>(kitchen.preparations.map((preparation) => preparation.id))
const ingredientIds = new Set<Key>(kitchen.ingredients.map((ingredient) => ingredient.id))

const preparationNames = new Map<Key, string>(
  kitchen.preparations.map((preparation) => [preparation.id, preparation.name]),
)
const namesOf = (keys: readonly Key[]) =>
  keys.map((key) => preparationNames.get(key) ?? String(key))

const definition = defineGraph({
  marks: [
    edges(kitchen.recipes, {
      name: 'recipes',
      layer: 'recipes',
      source: 'from',
      target: 'to',
      supportedBy: 'madeWith',
      stroke: 'var(--graph-cat-2)',
      width: 2.5,
      dash: 'dashed',
    }),
    edges(kitchen.preparations, {
      name: 'preparations',
      layer: 'preparations',
      source: 'from',
      target: 'to',
      supportedBy: 'madeWith',
      stroke: 'var(--graph-cat-1)',
      width: 2,
      merge: true,
      aggregate: {
        label: { text: (aggregate) => String(aggregate.count), background: true, size: 16 },
      },
      ends: {
        source: { label: { text: 'made', size: 16, background: true } },
        target: { label: { text: 'used', size: 16, background: true } },
      },
    }),
    edges(kitchen.ingredients, {
      name: 'ingredients',
      layer: 'ingredients',
      source: 'from',
      target: 'to',
      stroke: 'var(--graph-edge)',
      width: 4,
      ends: {
        source: { label: { text: 'stock', size: 16, background: true } },
        target: { label: { text: 'used', size: 16, background: true } },
      },
    }),
    nodes(kitchen.items, {
      x: 'x',
      y: 'y',
      parent: 'parent',
      color: 'kind',
      size: 20,
      label: {
        text: 'label',
        size: 16,
        placement: (item) => (item.parent === null || item.kind === 'tool' ? 'top' : 'bottom'),
      },
      container: { padding: (item) => (item.parent === null ? 27 : 32) },
    }),
  ],
  scales: {
    color: { domain: ['dish', 'ingredient', 'tool', 'place'] },
  },
  view: { padding: { top: 56, right: 264, bottom: 44, left: 16 } },
  states: {
    carrier: { stroke: 'var(--graph-cat-6)', strokeWidth: 3.5, raise: true },
    payload: { stroke: 'var(--graph-cat-7)', strokeWidth: 3.5, raise: true },
    down: {
      stroke: 'var(--graph-cat-4)',
      strokeWidth: 3.5,
      dash: 'dotted',
      raise: true,
      partial: { strokeWidth: 1.5, dash: 'solid', opacity: 0.8 },
    },
  },
  support: { carriers: 'carrier', carried: 'payload' },
  interaction: { select: 'single', openMerges: true },
})

export function mount(container: HTMLElement): GraphInstance {
  const graph = mountGraph(container, {
    definition,
    ariaLabel: messages.graphLabel(kitchen.items.length, edgeTotal),
  })

  const bundles: readonly (readonly Key[])[] = (() => {
    const found = new Map<string, readonly Key[]>()
    for (const preparation of kitchen.preparations) {
      const id = graph.merges.of(preparation.id)
      if (id === null) continue
      const members = graph.merges.members(id)
      if (members.length > 1 && !found.has(id)) found.set(id, members)
    }
    return [...found.values()]
  })()

  const status = document.createElement('output')
  status.className = 'example-status impact-status'
  container.append(status)

  const panel = document.createElement('aside')
  panel.className = 'example-panel impact-panel'
  const panelTitle = document.createElement('h2')
  panelTitle.textContent = messages.impactTitle
  const summary = document.createElement('p')
  const body = document.createElement('div')
  panel.append(panelTitle, summary, body)
  container.append(panel)

  const actions = document.createElement('div')
  actions.className = 'example-actions impact-actions'
  const modeButton = document.createElement('button')
  modeButton.type = 'button'
  modeButton.className = 'example-button'
  const restoreButton = document.createElement('button')
  restoreButton.type = 'button'
  restoreButton.className = 'example-button'
  restoreButton.textContent = messages.restore
  const layerGroup = document.createElement('div')
  layerGroup.className = 'example-actions-group impact-layer-group'
  const layerButtons: {
    readonly name: 'recipes' | 'preparations' | 'ingredients'
    readonly button: HTMLButtonElement
  }[] = []
  for (const name of ['recipes', 'preparations', 'ingredients'] as const) {
    const label = messages.layerShort[name] ?? name
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'example-button'
    button.textContent = label
    button.title = messages.layers[name] ?? label
    button.addEventListener('click', () => {
      graph.layers.toggle(name)
      syncLayers()
    })
    layerButtons.push({ name, button })
    layerGroup.append(button)
  }
  actions.append(modeButton, restoreButton, layerGroup)
  container.append(actions)

  function syncLayers(): void {
    for (const { name, button } of layerButtons) {
      button.setAttribute('aria-pressed', String(!graph.layers.isHidden(name)))
    }
  }

  let removing = false
  const removed = new Set<Key>()
  let downEdges: ReadonlySet<Key> = new Set()
  let describeHover: ((down: ReadonlySet<Key>) => string) | null = null

  function syncMode(): void {
    modeButton.textContent = messages.mode(removing)
    modeButton.setAttribute('aria-pressed', String(removing))
  }

  function renderStatus(): void {
    status.textContent = describeHover ? describeHover(downEdges) : messages.hint
  }

  function renderImpact(): void {
    if (removed.size === 0) {
      summary.textContent = messages.impactEmpty
      body.replaceChildren()
      renderStatus()
      return
    }
    const affected = kitchen.recipes.filter((recipe) => downEdges.has(recipe.id))
    const lost = kitchen.preparations.filter((preparation) => downEdges.has(preparation.id))
    summary.textContent = messages.impactSummary(removed.size, lost.length, affected.length)
    const title = document.createElement('h2')
    title.textContent = messages.impactRecipes
    const list = document.createElement('ul')
    for (const recipe of affected) {
      const item = document.createElement('li')
      item.textContent = recipe.name
      list.append(item)
    }
    const rows: HTMLElement[] = [title, list]
    for (const members of bundles) {
      const down = members.filter((key) => graph.states.has('down', { kind: 'edge', key })).length
      if (down === 0 || down === members.length) continue
      const line = document.createElement('p')
      line.textContent = messages.impactMerged(
        messages.merged(namesOf(members)),
        messages.lostOf(down, members.length),
      )
      rows.push(line)
    }
    body.replaceChildren(...rows)
    renderStatus()
  }

  function applyDown(): void {
    const down = new Set<Key>(removed)
    for (const ingredient of removed) {
      for (const key of graph.support.carried(ingredient).edges) down.add(key)
    }
    downEdges = down
    graph.states.set('down', { edges: [...down] })
    renderImpact()
  }

  graph.on('click', ({ target }) => {
    if (!removing || target?.kind !== 'edge' || target.mark !== 'ingredients') return
    removed.add(target.key)
    applyDown()
  })

  graph.on('pointerenter', ({ target }) => {
    if (!target) {
      describeHover = null
      renderStatus()
      return
    }
    if (target.kind === 'node') {
      const kind = messages.kinds[target.datum.kind] ?? target.datum.kind
      describeHover = () => `${kind}: ${target.datum.label}`
      renderStatus()
      return
    }
    const aggregate = target.aggregate
    const keys = aggregate ? [...aggregate.keys] : [target.key]
    const carriers = new Set<Key>()
    const load = new Set<Key>()
    for (const key of keys) {
      for (const carrier of graph.support.carriers(key).edges) carriers.add(carrier)
      for (const carried of graph.support.carried(key).edges) load.add(carried)
    }
    if (target.mark === 'recipes') {
      const preparations = [...carriers].filter((key) => preparationIds.has(key)).length
      describeHover = () => messages.recipe(target.datum.name, preparations)
    } else if (target.mark === 'preparations') {
      const ingredients = [...carriers].filter((key) => ingredientIds.has(key)).length
      const recipes = [...load].filter((key) => recipeIds.has(key)).length
      const base = messages.preparation(messages.merged(namesOf(keys)), ingredients, recipes)
      describeHover = (down) => {
        const lost = keys.filter((key) => down.has(key)).length
        return lost > 0 && lost < keys.length
          ? `${base}. ${messages.lostOf(lost, keys.length)}`
          : base
      }
    } else if (target.mark === 'ingredients') {
      const preparations = [...load].filter((key) => preparationIds.has(key)).length
      const { name, stock, used } = target.datum
      describeHover = () => messages.ingredient(name, stock, used, preparations)
    } else {
      describeHover = null
    }
    renderStatus()
  })

  graph.on('pointerleave', () => {
    describeHover = null
    renderStatus()
  })

  modeButton.addEventListener('click', () => {
    removing = !removing
    syncMode()
  })

  restoreButton.addEventListener('click', () => {
    removed.clear()
    applyDown()
  })

  syncMode()
  syncLayers()
  renderImpact()

  return graph
}
