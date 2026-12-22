import { separateGroups } from '../../core/group-separation'
import { type GroupTree, groupTree } from '../../core/group-tree'
import type { LayoutListener, LayoutRun } from '../../types'
import { separate } from './collider'
import type { GpuForce } from './gpu'
import { Ladder, LadderJob, runMultilevel } from './multilevel'
import {
  type ForceGraph,
  type ForceSettings,
  ForceSimulation,
  type LevelRun,
  prefersMultilevel,
} from './simulation'

export type Schedule = (task: () => void) => void

const batchTarget = 32
const elementsPerTarget = 200_000
const maxBatch = 256
const separationRounds = 10
const groupRounds = 64

export function settle(
  graph: ForceGraph,
  tree: GroupTree | null,
  fixed: Uint8Array,
  xy: Float32Array,
  settings: ForceSettings,
): void {
  if (!tree) {
    separate(graph.radius, graph.alive, fixed, xy, settings.spacing, separationRounds, graph.slots)
    return
  }
  separateGroups(tree, graph.alive, graph.radius, fixed, xy, {
    spacing: settings.spacing,
    groupSpacing: settings.groupSpacing,
    rounds: groupRounds,
    nodes: 'all',
    slots: graph.slots,
  })
}

export function snapshotInterval(graph: ForceGraph): number {
  let alive = 0
  for (let index = 0; index < graph.capacity; index++) alive += graph.alive[index] ?? 0
  const elements = alive + graph.edges.length / 2
  return Math.max(batchTarget, (elements / elementsPerTarget) * batchTarget)
}

export function runForce(
  graph: ForceGraph,
  settings: ForceSettings,
  listener: LayoutListener,
  budget: number,
  schedule: Schedule,
): LayoutRun {
  const job = new ForceJob(graph, settings)
  let stopped = false
  const loop = () => {
    if (stopped) return
    let result: Float32Array | null
    try {
      result = job.advance(performance.now() + budget) ? job.result() : null
    } catch (error) {
      stopped = true
      if (!listener.fail) throw error
      listener.fail(error)
      return
    }
    if (result) {
      stopped = true
      listener.end(result)
      return
    }
    listener.progress(job.snapshot(), job.progress)
    schedule(loop)
  }
  schedule(loop)
  return {
    pin: (index, x, y) => job.pin(index, x, y),
    stop: () => {
      stopped = true
    },
  }
}

export function runGpuForce(
  gpu: GpuForce,
  graph: ForceGraph,
  settings: ForceSettings,
  listener: LayoutListener,
  rescue: (xy: Float32Array) => LayoutRun,
): LayoutRun {
  const current = Float32Array.from(graph.xy)
  const pins = new Map<number, readonly [number, number]>()
  let fallback: LayoutRun | null = null
  let stopped = false
  let batch = 4
  const interval = snapshotInterval(graph)
  const fall = () => {
    gpu.destroy()
    fallback = rescue(current.slice())
    for (const [index, [x, y]] of pins) fallback.pin(index, x, y)
  }
  const loop = async () => {
    while (!stopped) {
      const started = performance.now()
      for (let k = 0; k < batch && !gpu.done; k++) gpu.step()
      const read = await gpu.read(current)
      if (stopped) return
      if (!read || gpu.lost) {
        fall()
        return
      }
      const elapsed = Math.max(performance.now() - started, 1)
      batch = Math.max(1, Math.min(maxBatch, Math.round((batch * interval) / elapsed)))
      if (gpu.done) {
        stopped = true
        gpu.destroy()
        settle(
          graph,
          groupTree(graph.capacity, graph.alive, graph.groups),
          gpu.fixed,
          current,
          settings,
        )
        listener.end(current.slice())
        return
      }
      listener.progress(current.slice(), gpu.progress)
    }
  }
  loop().catch((error: unknown) => {
    if (stopped || fallback) throw error
    fall()
  })
  return {
    pin(index, x, y) {
      pins.set(index, [x, y])
      if (fallback) fallback.pin(index, x, y)
      else gpu.pin(index, x, y)
    },
    stop() {
      stopped = true
      fallback?.stop()
      gpu.destroy()
    },
  }
}

export function runMultilevelForce(
  graph: ForceGraph,
  settings: ForceSettings,
  listener: LayoutListener,
  budget: number,
  schedule: Schedule,
  gpu: ((graph: ForceGraph, level: LevelRun) => GpuForce | null) | null,
): LayoutRun {
  return runMultilevel(new Ladder(graph, settings), settings, listener, {
    budget,
    schedule,
    interval: snapshotInterval(graph),
    gpu,
    settle: (fixed, xy) => settle(graph, null, fixed, xy, settings),
  })
}

export class ForceJob {
  readonly #graph: ForceGraph
  readonly #settings: ForceSettings
  readonly #simulation: ForceSimulation

  constructor(graph: ForceGraph, settings: ForceSettings) {
    this.#graph = graph
    this.#settings = settings
    this.#simulation = new ForceSimulation(graph, settings)
  }

  get progress(): number {
    return this.#simulation.progress
  }

  pin(index: number, x: number, y: number): void {
    this.#simulation.pin(index, x, y)
  }

  advance(until: number): boolean {
    const simulation = this.#simulation
    do simulation.step()
    while (!simulation.done && performance.now() < until)
    return simulation.done
  }

  snapshot(): Float32Array {
    const xy = new Float32Array(this.#graph.capacity * 2)
    this.#simulation.write(xy)
    return xy
  }

  result(): Float32Array {
    const xy = this.snapshot()
    const simulation = this.#simulation
    if (simulation.tree) settle(this.#graph, simulation.tree, simulation.fixed, xy, this.#settings)
    return xy
  }
}

export interface PooledJob {
  pin(index: number, x: number, y: number): void
  advance(until: number): boolean
  result(): Float32Array
}

export function pooledJob(graph: ForceGraph, settings: ForceSettings): PooledJob {
  return prefersMultilevel(graph, settings)
    ? new LadderJob(graph, settings)
    : new ForceJob(graph, settings)
}
