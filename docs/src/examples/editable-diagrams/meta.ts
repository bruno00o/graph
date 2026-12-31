import type { ExampleMeta } from '../types'

export default {
  title: 'Editable diagrams',
  description:
    'Teams of people as unfolded groups, with boxes, circles, labels, dashed and curved edges, saved as an editable draw.io or Visio diagram: nodes become shapes, groups become containers and edges stay attached when a node moves in the editor.',
  hint: 'Select a person, then download the diagram and open it in draw.io or Visio.',
  category: 'tools',
  order: 65,
  tags: ['Vanilla'],
  keywords: ['diagrams.net', 'vsdx', 'flowchart'],
  api: ['export'],
  guides: ['export#drawio-diagrams', 'export#visio-drawings'],
} satisfies ExampleMeta
