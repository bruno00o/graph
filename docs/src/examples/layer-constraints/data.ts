import { createHierarchy, type Item, type Link } from '../shared/data'
import { random } from '../shared/random'

export interface Step extends Item {
  readonly exit?: boolean
}

export interface Arrow extends Link {
  readonly span: number
  readonly weight: number
  readonly skip: boolean
}

export function createSteps(): { steps: Step[]; arrows: Arrow[] } {
  const { items, links } = createHierarchy(60, 90, 5)
  const next = random(23)
  const steps: Step[] = items.map((item, index) => ({
    ...item,
    exit: index % 17 === 16,
  }))
  const arrows: Arrow[] = links.map((link) => {
    const roll = next()
    return {
      ...link,
      span: roll < 0.25 ? 2 + Math.floor(next() * 2) : 1,
      weight: roll < 0.25 ? 1 : 1 + Math.floor(next() * 6),
      skip: roll > 0.93,
    }
  })
  return { steps, arrows }
}

export const exitKeys = (): string[] => {
  const { steps } = createSteps()
  return steps.filter((step) => step.exit === true).map((step) => step.id)
}
