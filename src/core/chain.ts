declare const process: { readonly versions?: { readonly node?: string | undefined } | undefined }

class Link {
  task: (() => void) | null

  constructor(task: () => void) {
    this.task = task
  }
}

export type Turn = ReturnType<typeof setTimeout> | Link

const links: Link[] = []
const shortestFrame = 4
const frameLate = 2
const frameGap = 4
const timerEvery = 50
let channel: MessageChannel | undefined
let arrived = 0
let watching = false
let lastFrame = 0
let lastTimer = 0
let previousFrame = 0
let frameStep = 1000 / 60

export function inNode(): boolean {
  try {
    return typeof process !== 'undefined' && process.versions?.node !== undefined
  } catch {
    return false
  }
}

export function canChain(): boolean {
  return !inNode() && typeof MessageChannel === 'function'
}

function arrive(): void {
  const link = links.shift()
  const task = link?.task
  if (link === undefined || !task) return
  link.task = null
  arrived++
  task()
}

function painting(): boolean {
  return (
    typeof document !== 'undefined' &&
    !document.hidden &&
    typeof requestAnimationFrame === 'function'
  )
}

function watch(time: number): void {
  if (previousFrame > 0)
    frameStep = Math.min(frameStep, Math.max(shortestFrame, time - previousFrame))
  previousFrame = time
  lastFrame = performance.now()
  if (links.length > 0) requestAnimationFrame(watch)
  else {
    watching = false
    previousFrame = 0
  }
}

function pause(): number {
  if (!painting()) return -1
  const now = performance.now()
  if (!watching) {
    watching = true
    lastFrame = now
    lastTimer = now
    requestAnimationFrame(watch)
    return -1
  }
  if (now - lastFrame > frameLate * frameStep) {
    lastFrame = now
    lastTimer = now
    return frameGap
  }
  if (now - lastTimer > timerEvery) {
    lastTimer = now
    return 0
  }
  return -1
}

export function defer(task: () => void, chained = true): Turn {
  if (!chained || !canChain()) return setTimeout(task, 0)
  const delay = pause()
  if (delay >= 0) return setTimeout(task, delay)
  const link = new Link(task)
  links.push(link)
  if (channel === undefined) {
    channel = new MessageChannel()
    channel.port1.onmessage = arrive
  }
  channel.port2.postMessage(null)
  return link
}

export function turns(): number {
  return arrived
}

export function cancelTurn(turn: Turn | undefined): void {
  if (turn instanceof Link) turn.task = null
  else clearTimeout(turn)
}
