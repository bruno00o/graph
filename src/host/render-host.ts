import { defaultPointBudget, type EdgePaths } from '../core/edge-paths'
import type { LoadedFamilies } from '../core/font-family'
import type { Scene } from '../core/scene'
import type { TiltEngine } from '../core/tilt-engine'
import { dev } from '../dev'
import { watchFonts } from '../dom/fonts'
import { awaitSize, forgetSize, takeSize } from '../dom/size'
import type { TextWidths } from '../dom/text-width'
import { observeTheme, type ResolvedTheme, type ThemeWatch } from '../dom/theme'
import type { ResolvedDefinition } from '../resolved-definition'
import type { PixelRatioOption } from '../types'
import type { ColorSource } from './environment'
import { FrameCost } from './frame-cost'
import type { GraphState, HostSurface, RendererFactory } from './graph-instance'
import { KeptFrame } from './kept-frame'
import type { PaletteColors } from './palette-colors'
import type { Renderer, RendererContext } from './renderer'
import type { ViewControl } from './view-control'

type Given = 'none' | 'losing' | 'lost' | 'restoring'

const restoreWait = 2000

let warnedUnavailable = false

function sameTheme(a: ResolvedTheme | null, b: ResolvedTheme): boolean {
  if (!a || a.font !== b.font) return false
  const keys = Object.keys(b) as (keyof ResolvedTheme)[]
  return keys.every((key) => key === 'font' || String(a[key]) === String(b[key]))
}

function samePalette(kept: Uint8Array, colors: Uint8Array): boolean {
  for (let at = 0; at < kept.length; at++) if (kept[at] !== colors[at]) return false
  return true
}

function sameSize(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.01
}

export interface RenderSource {
  surface(): HostSurface
  readonly createRenderer: RendererFactory
  readonly scene: Scene
  readonly colors: ColorSource
  readonly palette: PaletteColors
  readonly textWidths: TextWidths
  readonly views: Pick<ViewControl, 'refitLabels'>
  paths(): EdgePaths
  pixelRatio(): PixelRatioOption
  state(): GraphState
  patch(next: Partial<GraphState>): void
  definition(): ResolvedDefinition
  remeasured(): void
  reconstrain(): void
  drawNow(): void
  request(): void
  destroyed(): boolean
}

export class RenderHost {
  full = true
  settled = false
  positionsVersion = -1
  pixelRatio: number = window.devicePixelRatio || 1
  software: boolean | null = null
  flowTime = 0
  readonly cost: FrameCost = new FrameCost(() => this.renderer)
  #drawingLimit = Number.POSITIVE_INFINITY
  #wanted = 0
  #warnedEmpty = false
  #ratioQuery: MediaQueryList | null = null
  #themeWatch: ThemeWatch | null = null
  #resizeObserver: ResizeObserver | null = null
  #element: HTMLElement | null = null
  #measured = false
  #fontWatch: (() => void) | null = null
  #listened: HTMLCanvasElement | null = null
  readonly #renderers = new Map<HostSurface, Renderer>()
  readonly #engines = new WeakMap<Renderer, TiltEngine | null>()
  readonly #lost = new Set<HostSurface>()
  #own: HostSurface | null = null
  readonly #source: RenderSource
  #suspended: boolean
  #keep: boolean
  #given: Given = 'none'
  #asked = 0
  #context: RendererContext | null = null
  #wake: ReturnType<typeof setTimeout> | undefined
  #hidden = false
  #releasing = false
  #unavailable = false
  #theme: ResolvedTheme | null = null
  readonly #kept = new KeptFrame()

  constructor(source: RenderSource, suspended = false, keepFrame = true) {
    this.#source = source
    this.#suspended = suspended
    this.#keep = keepFrame
    const surface = source.surface()
    if (surface.ownCanvas && !suspended && !this.#create(surface, true)) this.#publish()
  }

  get renderer(): Renderer | null {
    return this.#renderers.get(this.#source.surface()) ?? null
  }

  get contextLost(): boolean {
    return !this.#suspended && this.#lost.has(this.#source.surface())
  }

  get suspended(): boolean {
    return this.#suspended
  }

  get drawable(): boolean {
    return !this.#unavailable || !this.#source.surface().ownCanvas
  }

  get keepsFrame(): boolean {
    return this.#keep
  }

  set keepsFrame(keep: boolean) {
    this.#keep = keep
    if (!keep) this.#kept.drop()
  }

  adoptLimits(): void {
    const limits = this.renderer?.limits?.()
    this.#source.paths().pointBudget = Math.min(
      defaultPointBudget,
      limits?.pathPoints ?? defaultPointBudget,
    )
    this.#drawingLimit = limits?.drawingBuffer ?? Number.POSITIVE_INFINITY
    if (limits || this.renderer) this.software = limits ? limits.software : null
  }

  #wantedRatio(software = this.software): number {
    const device = window.devicePixelRatio || 1
    const option = this.#source.pixelRatio()
    if (option === 'auto') return software ? Math.min(device, 1) : device
    return option === 'device' ? device : option
  }

  ratioFor(): number {
    if (!this.#source.surface().ownCanvas) return this.pixelRatio
    const { width, height } = this.#source.state()
    return Math.min(this.#wantedRatio(false), this.#drawingLimit / Math.max(width, height, 1))
  }

  refreshRatio(): void {
    if (!this.#source.surface().ownCanvas || this.#wanted === this.#wantedRatio()) return
    const { width, height } = this.#source.state()
    this.resize(width, height)
  }

  readonly refreshTheme = (): void => {
    const { scene, colors, palette, textWidths } = this.#source
    const theme = colors.theme()
    const previous = this.#theme
    const kept = this.#kept.held ? palette.colors.slice(0, palette.count * 4) : null
    this.#theme = theme
    this.renderer?.setTheme(theme)
    if (textWidths.setFont(theme.font) && scene.remeasure()) this.#source.remeasured()
    palette.resolve(true)
    if (kept && !(sameTheme(previous, theme) && samePalette(kept, palette.colors))) {
      this.#kept.drop()
    }
    this.#source.request()
  }

  suspend(): boolean {
    if (this.#suspended) return false
    this.#suspended = true
    const own = this.#own
    if (!own) return false
    if (this.#keep && this.#source.surface() === own && this.#renderers.has(own)) {
      this.#releasing = true
      return true
    }
    this.#hide(own)
    const renderer = this.#renderers.get(own)
    if (renderer) this.#release(own, renderer)
    return false
  }

  resume(): void {
    if (!this.#suspended) return
    this.#suspended = false
    const own = this.#own
    if (this.#releasing) {
      this.#releasing = false
      if (!own || this.#source.surface() !== own || !this.#stale(own)) return
      this.#take(own)
      this.#source.request()
      return
    }
    if (own && this.#source.surface() === own) this.#take(own)
    this.#source.request()
  }

  recover(): void {
    const own = this.#own
    if (this.#suspended || !own || this.#source.surface() !== own) return
    if (!this.#unavailable && !this.#lost.has(own)) return
    this.#take(own)
    this.#source.request()
  }

  #take(own: HostSurface): void {
    if (this.#acquire(own)) this.#ready()
    else if (this.#unavailable) this.#show(own)
    this.#publish()
  }

  #publish(): void {
    const drawable = this.drawable
    if (this.#source.state().drawable !== drawable) this.#source.patch({ drawable })
  }

  #show(own: HostSurface): void {
    if (!this.#hidden || this.#suspended) return
    this.#hidden = false
    own.events.style.visibility = ''
    this.#kept.drop()
  }

  drawn(now: number): void {
    this.cost.drawn(now)
    const own = this.#own
    if (!own || this.#source.surface() !== own) return
    this.#show(own)
    if (this.#releasing) this.#finish(own, true)
  }

  released(): void {
    const own = this.#own
    if (this.#releasing && own) this.#finish(own, false)
  }

  #finish(own: HostSurface, capture: boolean): void {
    this.#releasing = false
    const renderer = this.#renderers.get(own)
    if (capture && this.#keep && renderer) {
      const { width, height } = this.#source.state()
      this.#kept.capture(own.events, width, height)
    }
    this.#hide(own)
    if (renderer) this.#release(own, renderer)
  }

  #hide(own: HostSurface): void {
    this.#hidden = true
    own.events.style.visibility = 'hidden'
  }

  #release(own: HostSurface, renderer: Renderer): void {
    this.#renderers.delete(own)
    let context: RendererContext | null = null
    if (renderer.suspend) context = renderer.suspend()
    else renderer.destroy()
    this.#context = context
    this.#given = context ? 'losing' : 'none'
  }

  #stale(own: HostSurface): boolean {
    const renderer = this.#renderers.get(own)
    return (
      renderer !== undefined &&
      this.#engines.has(renderer) &&
      this.#engines.get(renderer) !== this.#source.definition().tilt
    )
  }

  #acquire(own: HostSurface): boolean {
    const renderer = this.#renderers.get(own)
    if (renderer) {
      if (!this.#stale(own)) return false
      renderer.destroy(false)
      this.#renderers.delete(own)
    }
    if (this.#lost.has(own)) return this.#retrieve(own)
    const given = this.#given
    if (given === 'losing' || given === 'restoring') return false
    if (given === 'lost' && this.#context) {
      this.#given = 'restoring'
      this.#context.restore()
      return false
    }
    this.#given = 'none'
    return this.#create(own, true)
  }

  #retrieve(own: HostSurface): boolean {
    const now = performance.now()
    if (this.#given === 'restoring' && now - this.#asked < restoreWait) return false
    const context = this.#context
    if (context?.lost()) {
      this.#given = 'restoring'
      this.#asked = now
      context.restore()
      return false
    }
    if (!context) return false
    this.#lost.delete(own)
    this.#given = 'none'
    if (this.#create(own)) return true
    this.#lost.add(own)
    return false
  }

  #ready(): void {
    this.full = true
    this.positionsVersion = -1
    this.cost.reset()
    this.adoptLimits()
    this.refreshTheme()
    const { width, height } = this.#source.state()
    this.resize(width, height)
  }

  #wakeLater(): void {
    clearTimeout(this.#wake)
    this.#wake = setTimeout(() => {
      this.#wake = undefined
      const own = this.#own
      if (this.#source.destroyed() || this.#suspended || !own) return
      if (this.#source.surface() === own) this.#take(own)
    })
  }

  resize(width: number, height: number, drawNow = true): void {
    const surface = this.#source.surface()
    let cleared = false
    if (surface.ownCanvas) {
      const canvas = surface.events
      const side = Math.max(width, height, 1)
      this.#wanted = this.#wantedRatio()
      this.pixelRatio = Math.min(this.#wanted, this.#drawingLimit / side)
      const across = Math.min(this.#drawingLimit, Math.max(1, Math.round(width * this.pixelRatio)))
      const down = Math.min(this.#drawingLimit, Math.max(1, Math.round(height * this.pixelRatio)))
      cleared = canvas.width !== across || canvas.height !== down
      if (canvas.width !== across) canvas.width = across
      if (canvas.height !== down) canvas.height = down
    }
    if (dev && !this.#warnedEmpty && (width === 0 || height === 0)) {
      this.#warnedEmpty = true
      console.warn('graph: the container measures 0 px; give it a width and a height')
    }
    this.#kept.place(width, height)
    this.#source.patch({ width, height })
    this.#source.reconstrain()
    if (cleared && drawNow && this.settled && this.renderer) {
      this.#source.drawNow()
      return
    }
    this.#source.request()
  }

  watch(element: HTMLElement): void {
    const themeWatch = observeTheme(element, this.refreshTheme)
    this.#themeWatch = themeWatch
    this.#source.reconstrain()
    if (typeof ResizeObserver === 'function') {
      this.#resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[entries.length - 1]
        themeWatch.check()
        if (entry) this.#observed(entry.contentRect.width, entry.contentRect.height)
      })
      this.#element = element
      awaitSize(element)
      this.#resizeObserver.observe(element)
    } else {
      const { width, height } = element.getBoundingClientRect()
      if (width > 0 && height > 0) this.resize(width, height)
    }
    this.#watchRatio()
    this.#fontWatch = watchFonts(this.#onFonts)
  }

  measure(inFrame: boolean): void {
    if (!this.#element || !this.#source.surface().ownCanvas) return
    const size = takeSize(this.#element, inFrame)
    if (!size) return
    this.#measured = true
    this.resize(size.width, size.height, false)
  }

  #observed(width: number, height: number): void {
    const measured = this.#measured
    if (this.#element) forgetSize(this.#element)
    this.#measured = false
    const state = this.#source.state()
    if (measured && sameSize(state.width, width) && sameSize(state.height, height)) return
    this.resize(width, height)
  }

  readonly #onFonts = (families: LoadedFamilies): void => {
    const source = this.#source
    if (source.destroyed()) return
    const measured = source.textWidths.reload(families)
    const drawn = this.renderer?.reloadFonts?.(families) ?? false
    if (measured && source.scene.remeasure()) source.remeasured()
    if (measured) source.views.refitLabels()
    if (measured || drawn) source.request()
  }

  #watchRatio(): void {
    this.#ratioQuery?.removeEventListener('change', this.#onRatio)
    const ratio = window.devicePixelRatio || 1
    this.#ratioQuery = this.#source.surface().ownCanvas
      ? (window.matchMedia?.(`(resolution: ${ratio}dppx)`) ?? null)
      : null
    this.#ratioQuery?.addEventListener('change', this.#onRatio)
  }

  readonly #onRatio = (): void => {
    this.#watchRatio()
    const { width, height } = this.#source.state()
    this.resize(width, height)
  }

  readonly onContextLost = (event: Event): void => {
    event.preventDefault()
    const own = this.#own
    if (!own) return
    if (this.#given === 'losing') {
      this.#given = 'lost'
      if (!this.#suspended) this.#wakeLater()
      return
    }
    this.#lost.add(own)
    this.#hide(own)
    const renderer = this.#renderers.get(own)
    this.#renderers.delete(own)
    if (!renderer) return
    if (renderer.suspend) this.#context = renderer.suspend()
    else renderer.destroy()
  }

  readonly onContextRestored = (): void => {
    const source = this.#source
    const own = this.#own
    if (source.destroyed() || !own) return
    this.#lost.delete(own)
    if (this.#given === 'restoring') this.#given = 'none'
    if (this.#suspended) {
      this.#giveBack(own)
      return
    }
    if (source.surface() !== own) return
    if (!this.#create(own)) {
      this.#lost.add(own)
      return
    }
    this.#ready()
  }

  #giveBack(own: HostSurface): void {
    if (this.#context) {
      this.#given = 'losing'
      this.#context.lose()
      return
    }
    if (!this.#create(own)) return
    const renderer = this.#renderers.get(own)
    if (renderer) this.#release(own, renderer)
  }

  #create(surface: HostSurface, fresh = false): boolean {
    const source = this.#source
    try {
      this.#renderers.get(surface)?.destroy()
      const engine = source.definition().tilt
      const renderer = source.createRenderer(surface.events, () => source.request(), engine)
      this.#renderers.set(surface, renderer)
      this.#engines.set(renderer, engine)
      this.#unavailable = false
      return true
    } catch (error) {
      if (fresh) this.#refused(error)
      else if (dev) console.warn('graph: cannot restore the WebGL context', error)
      return false
    }
  }

  #refused(error: unknown): void {
    this.#unavailable = true
    if (!dev || warnedUnavailable) return
    warnedUnavailable = true
    console.warn(
      'graph: WebGL2 is not available, so the graph draws nothing; data, layouts, view, ' +
        'selection, picking and SVG exports still work, and the store reads drawable: false',
      error,
    )
  }

  listen(surface: HostSurface): void {
    if (!surface.ownCanvas || this.#listened) return
    const canvas = surface.events
    canvas.addEventListener('webglcontextlost', this.onContextLost)
    canvas.addEventListener('webglcontextrestored', this.onContextRestored)
    this.#listened = canvas
    this.#own = surface
    if (this.#suspended) this.#hide(surface)
  }

  unlisten(): void {
    const canvas = this.#listened
    if (!canvas) return
    this.#listened = null
    canvas.removeEventListener('webglcontextlost', this.onContextLost)
    canvas.removeEventListener('webglcontextrestored', this.onContextRestored)
  }

  enter(surface: HostSurface): void {
    if (surface.ownCanvas && !this.#suspended && !this.#acquire(surface) && this.#unavailable) {
      this.#show(surface)
    }
    this.#publish()
    if (!surface.ownCanvas) this.#kept.drop()
    this.full = true
    this.positionsVersion = -1
    this.cost.reset()
    this.#themeWatch?.check()
    this.adoptLimits()
    this.refreshTheme()
    this.#watchRatio()
  }

  attach(surface: HostSurface, create: (invalidate: () => void) => Renderer): void {
    this.#renderers.get(surface)?.destroy()
    this.#renderers.set(
      surface,
      create(() => this.#source.request()),
    )
    if (surface !== this.#source.surface()) return
    this.full = true
    this.adoptLimits()
    this.refreshTheme()
  }

  detach(surface: HostSurface): void {
    this.#renderers.get(surface)?.destroy()
    this.#renderers.delete(surface)
    if (surface === this.#source.surface()) this.full = true
  }

  unwatch(): void {
    clearTimeout(this.#wake)
    this.#wake = undefined
    this.#kept.drop()
    this.cost.stop()
    if (this.#element) forgetSize(this.#element)
    this.#resizeObserver?.disconnect()
    this.#ratioQuery?.removeEventListener('change', this.#onRatio)
    this.#themeWatch?.stop()
    this.#fontWatch?.()
    this.#fontWatch = null
  }

  release(): void {
    this.cost.stop()
    for (const renderer of this.#renderers.values()) renderer.destroy()
    this.#renderers.clear()
  }
}
