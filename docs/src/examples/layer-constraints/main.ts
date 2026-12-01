import { defineGraph, edges, type GraphInstance, mountGraph, nodes } from '@bruno00o/graph'
import { layers } from '@bruno00o/graph/layouts'
import { type Arrow, createSteps, exitKeys, type Step } from './data'
import { messages } from './messages'
import '../shared/overlays.css'
import '../shared/controls.css'

export function mount(container: HTMLElement): GraphInstance {
  const { steps, arrows } = createSteps()
  const last = exitKeys()
  let constrained = true
  const layout = () =>
    constrained
      ? layers<Step, Arrow>({
          direction: 'right',
          edgeSpan: 'span',
          edgeWeight: 'weight',
          edgeLayers: (arrow) => !arrow.skip,
          last,
        })
      : layers<Step, Arrow>({ direction: 'right' })

  const graph = mountGraph(container, {
    definition: defineGraph({
      marks: [
        edges<Arrow>(arrows, {
          source: 'from',
          target: 'to',
          arrow: 'target',
          opacity: 0.6,
          stroke: (arrow) => (arrow.skip ? 'var(--graph-accent)' : 'var(--graph-edge)'),
          dash: (arrow) => (arrow.skip ? 'dashed' : 'solid'),
        }),
        nodes<Step>(steps, { color: 'group', size: 'weight', label: 'label' }),
      ],
      scales: { size: { range: [10, 26] } },
      layout: layout(),
    }),
    ariaLabel: messages.graphLabel(steps.length, arrows.length),
  })

  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.className = 'example-button'
  toggle.textContent = messages.toggle(true)
  toggle.addEventListener('click', () => {
    constrained = !constrained
    toggle.textContent = messages.toggle(constrained)
    void graph.layout.run(layout(), { fit: true })
  })
  const actions = document.createElement('div')
  actions.className = 'example-actions'
  actions.append(toggle)
  container.append(actions)

  return graph
}
