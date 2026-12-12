import type { LayoutWork } from '../types'

declare const process: { readonly versions?: { readonly node?: string | undefined } | undefined }

class Link {
  task: (() => void) | null

  constructor(task: () => void) {
    this.task = task
  }
}

export type Turn = ReturnType<typeof setTimeout> | Link

const links: Link[] = []
let channel: MessageChannel | undefined
let arrived = 0

function inNode(): boolean {
  try {
    return typeof process !== 'undefined' && process.versions?.node !== undefined
  } catch {
    return false
  }
}

export function canChain(): boolean {
  return !inNode() && typeof MessageChannel === 'function'
}

export function chaining(work: LayoutWork | undefined): boolean {
  return work?.workers === false && canChain()
}

function arrive(): void {
  const link = links.shift()
  const task = link?.task
  if (link === undefined || !task) return
  link.task = null
  arrived++
  task()
}

function throttled(): boolean {
  return typeof document === 'undefined' || document.hidden
}

export function defer(task: () => void, chained: boolean): Turn {
  if (!chained || !throttled()) return setTimeout(task, 0)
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
