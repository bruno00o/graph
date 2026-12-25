import { groupingOf } from './core/group-keys'
import type { MadeMark } from './known-options'
import type { Mark } from './types'

type Warn = (options: object, marks: readonly MadeMark[]) => void

let warn: Warn | null = null
let waiting: Parameters<Warn>[] | null = null

function madeMark(mark: Mark): MadeMark {
  const { options } = mark as unknown as { readonly options: object }
  return { maker: groupingOf(mark) ? 'groups' : (mark.type as MadeMark['maker']), options }
}

function settle(next: Warn): void {
  warn = next
  for (const call of waiting ?? []) next(...call)
  waiting = null
}

export function checkOptions(options: { readonly marks: readonly Mark[] }): void {
  const call: Parameters<Warn> = [options, options.marks.map(madeMark)]
  if (warn) {
    warn(...call)
    return
  }
  if (waiting) {
    waiting.push(call)
    return
  }
  waiting = [call]
  void import('./known-options').then(
    (module) => settle(module.warnUnknownOptions),
    () => settle(() => {}),
  )
}
