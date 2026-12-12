export const messages = {
  graphLabel: 'Graph of four hundred and eighty nodes in six groups',
  galleryTitle: 'One PNG per group',
  imageLabel: (group: string) => `PNG of group ${group}, drawn in the worker`,
  download: (group: string) => `Download the PNG of group ${group}`,
  again: 'Export the groups again',
  working: 'Exporting in a worker',
  done: (count: number, duration: number) =>
    `${count} PNG exported in the worker in ${duration} ms. The page ran no layout and drew no image.`,
  failed: (reason: string) => `The worker could not draw: ${reason}`,
} as const
