import { defineGraph, edges, type GraphInstance, mountGraph, nodes } from '@bruno00o/graph'
import { indentedTree } from '@bruno00o/graph/layouts'
import { elbowRouting } from '@bruno00o/graph/routing'
import { type Item, items, type Link, links } from './data'
import { messages } from './messages'
import '../shared/overlays.css'

type Look = keyof typeof messages.looks

const fill = (item: Item) =>
  item.branch === 0 ? 'var(--graph-ink)' : `var(--graph-cat-${item.branch})`

const looks = {
  boxes: nodes<Item>(items, {
    shape: 'box',
    size: 22,
    cornerRadius: 0.35,
    label: 'label',
    fill,
  }),
  dots: nodes<Item>(items, {
    size: 11,
    label: { text: 'label', placement: 'right' },
    fill,
  }),
}

const define = (look: Look) =>
  defineGraph({
    marks: [edges<Link>(links, { source: 'parent', target: 'child', width: 1.5 }), looks[look]],
    layout: indentedTree({ indent: 28 }),
    routing: elbowRouting(),
  })

export function mount(container: HTMLElement): GraphInstance {
  let look: Look = 'boxes'

  const graph = mountGraph(container, {
    definition: define(look),
    ariaLabel: messages.graphLabel(items.length),
  })

  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'example-button'
  button.textContent = messages.look(messages.looks[look])
  button.addEventListener('click', () => {
    look = look === 'boxes' ? 'dots' : 'boxes'
    button.textContent = messages.look(messages.looks[look])
    graph.update({ definition: define(look) })
    void graph.layout.run(undefined, { fit: true })
  })

  const actions = document.createElement('div')
  actions.className = 'example-actions'
  actions.append(button)
  container.append(actions)

  return graph
}
