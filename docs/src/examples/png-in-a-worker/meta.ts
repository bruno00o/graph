import type { ExampleMeta } from '../types'

export default {
  title: 'PNG exports in a Web Worker',
  description:
    'A Web Worker builds one graph per group with createGraph from the headless entry point, lays each out, and draws it to a PNG with exportPng on an OffscreenCanvas. The page keeps its own graph and receives the images as they come.',
  hint: 'Export the groups again: the worker draws every PNG while the page stays free. Click an image to download it.',
  category: 'tools',
  order: 130,
  tags: ['Vanilla'],
  keywords: ['batch', 'background thread', 'thumbnails'],
  api: ['create-graph', 'export'],
  guides: ['server-side-extracts#in-a-browser-or-a-worker', 'export#png-and-svg'],
} satisfies ExampleMeta
