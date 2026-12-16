import type { BuiltInState, NodeStateStyle, StateKindStyles } from '../types'

export const builtInStates: readonly BuiltInState[] = ['selected', 'hovered', 'focused']

export const maxFreeStates: number = 32 - builtInStates.length

export function isBuiltInState(name: string): name is BuiltInState {
  return (builtInStates as readonly string[]).includes(name)
}

export function freeStateNames(states: Readonly<Record<string, unknown>>): string[] {
  return Object.keys(states).filter((name) => !isBuiltInState(name))
}

export function partialStateNames(states: Readonly<Record<string, unknown>>): Set<string> {
  const partial = new Set<string>()
  for (const name of freeStateNames(states)) {
    if (
      styleFor((states as Record<string, NodeStateStyle | StateKindStyles>)[name], 'edges')
        ?.partial !== undefined
    )
      partial.add(name)
  }
  return partial
}

export function byKind(value: NodeStateStyle | StateKindStyles): value is StateKindStyles {
  return value.nodes !== undefined || value.edges !== undefined || value.shapes !== undefined
}

export function styleFor(
  value: NodeStateStyle | StateKindStyles | undefined,
  kind: 'nodes' | 'edges' | 'shapes',
): NodeStateStyle | undefined {
  if (value === undefined) return undefined
  return byKind(value) ? value[kind] : value
}
