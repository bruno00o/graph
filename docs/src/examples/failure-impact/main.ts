import {
  defineGraph,
  edges,
  type GraphInstance,
  type Key,
  mountGraph,
  nodes,
} from '@bruno00o/graph'
import '../shared/overlays.css'
import { createInfrastructure } from './data'
import './failure-impact.css'
import { messages } from './messages'

const infrastructure = createInfrastructure()
const edgeTotal =
  infrastructure.services.length + infrastructure.links.length + infrastructure.cables.length
const serviceIds = new Set<Key>(infrastructure.services.map((service) => service.id))
const linkIds = new Set<Key>(infrastructure.links.map((link) => link.id))
const cableIds = new Set<Key>(infrastructure.cables.map((cable) => cable.id))

const definition = defineGraph({
  marks: [
    edges(infrastructure.services, {
      name: 'services',
      layer: 'services',
      source: 'from',
      target: 'to',
      supportedBy: 'over',
      stroke: 'var(--graph-cat-2)',
      width: 2.5,
      dash: 'dashed',
    }),
    edges(infrastructure.links, {
      name: 'network',
      layer: 'network',
      source: 'from',
      target: 'to',
      supportedBy: 'over',
      stroke: 'var(--graph-cat-1)',
      width: 2,
      merge: true,
      aggregate: {
        label: { text: (aggregate) => String(aggregate.count), background: true, size: 13 },
      },
      ends: {
        source: { label: { text: 'fromPort', size: 13, background: true } },
        target: { label: { text: 'toPort', size: 13, background: true } },
      },
    }),
    edges(infrastructure.cables, {
      name: 'cabling',
      layer: 'cabling',
      source: 'from',
      target: 'to',
      stroke: 'var(--graph-edge)',
      width: 4,
      ends: {
        source: { label: { text: 'fromPort', size: 13, background: true } },
        target: { label: { text: 'toPort', size: 13, background: true } },
      },
    }),
    nodes(infrastructure.places, {
      x: 'x',
      y: 'y',
      parent: 'parent',
      color: 'kind',
      size: (place) => (place.kind === 'app' ? 11 : 13),
      label: 'label',
      container: { padding: 16 },
    }),
  ],
  scales: {
    color: { domain: ['app', 'host', 'switch', 'rack'] },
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
    ariaLabel: messages.graphLabel(infrastructure.places.length, edgeTotal),
  })

  const bundles: readonly (readonly Key[])[] = (() => {
    const found = new Map<string, readonly Key[]>()
    for (const link of infrastructure.links) {
      const id = graph.merges.of(link.id)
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
    readonly name: 'services' | 'network' | 'cabling'
    readonly button: HTMLButtonElement
  }[] = []
  for (const name of ['services', 'network', 'cabling'] as const) {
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

  let cutting = false
  const cutCables = new Set<Key>()
  let downEdges: ReadonlySet<Key> = new Set()
  let describeHover: ((down: ReadonlySet<Key>) => string) | null = null

  function syncMode(): void {
    modeButton.textContent = messages.mode(cutting)
    modeButton.setAttribute('aria-pressed', String(cutting))
  }

  function renderStatus(): void {
    status.textContent = describeHover ? describeHover(downEdges) : messages.hint
  }

  function renderImpact(): void {
    if (cutCables.size === 0) {
      summary.textContent = messages.impactEmpty
      body.replaceChildren()
      renderStatus()
      return
    }
    const affected = infrastructure.services.filter((service) => downEdges.has(service.id))
    const downLinks = infrastructure.links.filter((link) => downEdges.has(link.id))
    summary.textContent = messages.impactSummary(cutCables.size, downLinks.length, affected.length)
    const rows: HTMLElement[] = []
    if (affected.length === 0) {
      const none = document.createElement('p')
      none.textContent = messages.impactNone
      rows.push(none)
    } else {
      const title = document.createElement('h2')
      title.textContent = messages.impactServices
      const list = document.createElement('ul')
      for (const service of affected) {
        const item = document.createElement('li')
        item.textContent = service.name
        list.append(item)
      }
      rows.push(title, list)
    }
    for (const members of bundles) {
      const down = members.filter((key) => graph.states.has('down', { kind: 'edge', key })).length
      if (down === 0 || down === members.length) continue
      const line = document.createElement('p')
      line.textContent = messages.impactBundle(down, members.length)
      rows.push(line)
    }
    body.replaceChildren(...rows)
    renderStatus()
  }

  function applyDown(): void {
    const down = new Set<Key>(cutCables)
    for (const cable of cutCables) {
      for (const key of graph.support.carried(cable).edges) down.add(key)
    }
    downEdges = down
    graph.states.set('down', { edges: [...down] })
    renderImpact()
  }

  graph.on('click', ({ target }) => {
    if (!cutting || target?.kind !== 'edge' || target.mark !== 'cabling') return
    cutCables.add(target.key)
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
    if (target.mark === 'services') {
      const over = [...carriers].filter((key) => linkIds.has(key)).length
      describeHover = () => messages.service(target.datum.name, over)
    } else if (target.mark === 'network') {
      const cables = [...carriers].filter((key) => cableIds.has(key)).length
      const connections = [...load].filter((key) => serviceIds.has(key)).length
      const base = () => messages.link(target.datum.name, cables, connections)
      if (!aggregate || aggregate.count < 2) {
        describeHover = base
      } else {
        describeHover = (down) => {
          const cut = aggregate.keys.filter((key) => down.has(key)).length
          return cut > 0 && cut < aggregate.count
            ? `${base()}. ${messages.merged(aggregate.count)}. ${messages.impactBundle(cut, aggregate.count)}`
            : `${base()}. ${messages.merged(aggregate.count)}`
        }
      }
    } else if (target.mark === 'cabling') {
      const links = [...load].filter((key) => linkIds.has(key)).length
      describeHover = () => messages.cable(target.datum.name, links)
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
    cutting = !cutting
    syncMode()
  })

  restoreButton.addEventListener('click', () => {
    cutCables.clear()
    applyDown()
  })

  syncMode()
  syncLayers()
  renderImpact()

  return graph
}
