import { defineGraph, edges, type GraphInstance, mountGraph, nodes } from '@bruno00o/graph'
import { type TreeDirection, tree } from '@bruno00o/graph/layouts'
import { orthogonalRouting } from '@bruno00o/graph/routing'
import { type Item, items, type Link, links } from './data'
import { messages } from './messages'
import '../shared/overlays.css'

type Shape = keyof typeof messages.shapes

const shapes = Object.keys(messages.shapes) as Shape[]
const directions = Object.keys(messages.directions) as TreeDirection[]

const next = <T>(list: readonly T[], value: T): T =>
  list[(list.indexOf(value) + 1) % list.length] ?? value

function button(text: string, onClick: (element: HTMLButtonElement) => void): HTMLButtonElement {
  const element = document.createElement('button')
  element.type = 'button'
  element.className = 'example-button'
  element.textContent = text
  element.addEventListener('click', () => onClick(element))
  return element
}

export function mount(container: HTMLElement): GraphInstance {
  let shape: Shape = 'mindMap'
  let direction: TreeDirection = 'right'

  const define = () => {
    const sideways = direction === 'right' || direction === 'left'
    return defineGraph({
      marks: [
        edges<Link>(links, { source: 'parent', target: 'child', width: 1.5 }),
        nodes<Item>(items, {
          shape: 'box',
          size: 24,
          cornerRadius: 0.35,
          label: 'label',
          fill: (item) =>
            item.branch === 0 ? 'var(--graph-ink)' : `var(--graph-cat-${item.branch})`,
        }),
      ],
      layout: tree({
        direction,
        bothSides: shape === 'mindMap',
        layerSpacing: 40,
        nodeSpacing: sideways ? 10 : 14,
      }),
      routing: orthogonalRouting({
        axis: sideways ? 'horizontal' : 'vertical',
        radius: shape === 'mindMap' ? 14 : 6,
      }),
    })
  }

  const graph = mountGraph(container, {
    definition: define(),
    ariaLabel: messages.graphLabel(items.length),
  })
  const redraw = () => {
    graph.update({ definition: define() })
    void graph.layout.run(undefined, { fit: true })
  }

  const actions = document.createElement('div')
  actions.className = 'example-actions'
  actions.append(
    button(messages.shape(messages.shapes[shape]), (element) => {
      shape = next(shapes, shape)
      element.textContent = messages.shape(messages.shapes[shape])
      redraw()
    }),
    button(messages.direction(messages.directions[direction]), (element) => {
      direction = next(directions, direction)
      element.textContent = messages.direction(messages.directions[direction])
      redraw()
    }),
  )
  container.append(actions)

  return graph
}
