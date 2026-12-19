import { followState } from '../core/follow'
import { dev } from '../dev'

const waiting: (() => void)[] = []
let failed = false

export function followFailed(): boolean {
  return failed
}

export function loadFollow(request: () => void): void {
  if (followState.create || failed) return
  waiting.push(request)
  if (followState.busy) return
  followState.busy = true
  void import('./follow').then(
    (module) => {
      followState.create = module.createFollow
      followState.busy = false
      for (const next of waiting.splice(0)) next()
    },
    (error: unknown) => {
      followState.busy = false
      failed = true
      waiting.length = 0
      if (dev) {
        console.warn('graph: the follow pass did not load, followed edges draw as chords', error)
      }
    },
  )
}
