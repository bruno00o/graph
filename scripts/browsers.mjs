import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { platform } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { inflateSync } from 'node:zlib'
import { chromium, firefox, webkit } from 'playwright'
import {
  browserArgs,
  browserEnv,
  docsExamples,
  docsShowcases,
  docsSite,
  install,
  isolate,
  root,
  run as runCommand,
  serve,
} from './harness.mjs'

const { values: options } = parseArgs({
  allowNegative: true,
  options: {
    browser: { type: 'string', multiple: true },
    example: { type: 'string', multiple: true },
    build: { type: 'boolean', default: true },
    software: { type: 'boolean', default: false },
    headed: { type: 'boolean', default: false },
    workers: { type: 'string', default: '1' },
    out: { type: 'string', default: 'browser-results' },
  },
})

const out = resolve(root, options.out)
const workers = Math.max(1, Number(options.workers) || 1)
const viewport = { width: 1280, height: 900 }
const engines = { chromium, firefox, webkit }
const names = (options.browser ?? ['chromium', 'firefox', 'webkit']).flatMap((value) =>
  value.split(','),
)
for (const name of names) {
  if (!(name in engines)) throw new Error(`Unknown browser ${name}: chromium, firefox or webkit`)
}

const examples = join(root, 'dist-examples')
const buildExamples = ['pnpm', ['exec', 'vite', 'build']]
const lowCapsPages = ['vanilla', 'routing', 'ends', 'bundling', 'layout', 'tilt']
const noWebglPages = ['vanilla', 'react']
const forcedPages = ['vanilla']
const pngPages = ['headless-png']
const queryPages = [
  { name: 'routing-corners', page: 'routing', query: 'nodes=2&corner=0&width=12' },
  { name: 'preview-shadow', page: 'preview', query: 'root=shadow' },
  { name: 'map-stack', page: 'map', query: 'stack' },
  { name: 'map-waypoints', page: 'map', query: 'waypoints&projection=mercator' },
  { name: 'map-follow', page: 'map', query: 'follow&projection=mercator' },
  { name: 'map-follow-globe', page: 'map', query: 'follow' },
  { name: 'map-shapes', page: 'map', query: 'shapes' },
  { name: 'map-shapes-flat', page: 'map', query: 'shapes&projection=mercator' },
  { name: 'map-pinned', page: 'map', query: 'shapes&pinned' },
  { name: 'map-switch', page: 'map', query: 'switch' },
  {
    name: 'map-unplaced',
    page: 'map',
    query: 'unplaced=0.3&shared=0.2&spread&projection=mercator',
  },
]

function examplePages(directory) {
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== 'assets' && entry.name !== 'bench')
    .filter((entry) => existsSync(join(directory, entry.name, 'index.html')))
    .map((entry) => ({
      name: entry.name,
      path: `/${entry.name}/`,
      ...(pngPages.includes(entry.name) ? { png: true } : {}),
    }))
}

const docs = await docsExamples()
const showcases = await docsShowcases()

const suites = [
  {
    name: 'examples',
    directory: examples,
    build: buildExamples,
    pages: (directory) => {
      const pages = examplePages(directory)
      const extra = queryPages.flatMap(({ name, page, query }) => {
        const entry = pages.find((candidate) => candidate.name === page)
        return entry ? [{ name, path: `${entry.path}?${query}` }] : []
      })
      return [...pages, ...extra]
    },
  },
  {
    name: 'low',
    directory: examples,
    build: buildExamples,
    pages: (directory) =>
      examplePages(directory)
        .filter((entry) => lowCapsPages.includes(entry.name))
        .map((entry) => ({ ...entry, path: `${entry.path}?caps=low` })),
  },
  {
    name: 'nowebgl',
    directory: examples,
    build: buildExamples,
    pages: (directory) =>
      examplePages(directory)
        .filter((entry) => noWebglPages.includes(entry.name))
        .map((entry) => ({ ...entry, webgl: false })),
  },
  {
    name: 'forced',
    directory: examples,
    build: buildExamples,
    pages: (directory) =>
      examplePages(directory)
        .filter((entry) => forcedPages.includes(entry.name))
        .map((entry) => ({ ...entry, media: { forcedColors: 'active', colorScheme: 'dark' } })),
  },
  {
    name: 'docs',
    directory: docsSite,
    build: ['pnpm', ['docs:build']],
    pages: () => docs.map(({ slug }) => ({ name: slug, path: `/examples/${slug}/` })),
  },
  {
    name: 'showcase',
    directory: docsSite,
    build: ['pnpm', ['docs:build']],
    pages: () => showcases.map(({ slug }) => ({ name: slug, path: `/showcase/${slug}/` })),
  },
]

const expectations = {
  'examples/explore': { select: false },
  'examples/filter': { select: false },
  'examples/preview': { preview: true },
  'examples/preview-shadow': { preview: true },
  'examples/labels': { focusLabel: 'n2' },
  'examples/routing-corners': { cornerWidth: 12 },
  ...Object.fromEntries(docs.map(({ slug, meta }) => [`docs/${slug}`, meta.harness ?? {}])),
}
expectations['docs/elastic-drag'] = { ...expectations['docs/elastic-drag'], elastic: true }

const allowedErrors = []

const expectedSkips = []

function matches(id, filters) {
  if (!filters) return true
  const name = id.slice(id.indexOf('/') + 1)
  return filters
    .flatMap((value) => value.split(','))
    .some((filter) => {
      const pattern = new RegExp(
        `^${filter.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`,
      )
      return pattern.test(id) || pattern.test(name)
    })
}

function paeth(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  return pb <= pc ? b : c
}

function decodePng(buffer) {
  let offset = 8
  let header = null
  const chunks = []
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    const data = buffer.subarray(offset + 8, offset + 8 + length)
    if (type === 'IHDR') {
      header = {
        width: data.readUInt32BE(0),
        height: data.readUInt32BE(4),
        depth: data[8],
        color: data[9],
        interlace: data[12],
      }
    } else if (type === 'IDAT') chunks.push(data)
    else if (type === 'IEND') break
    offset += 12 + length
  }
  if (header?.depth !== 8 || header.interlace !== 0 || ![2, 6].includes(header.color)) {
    throw new Error('Unsupported screenshot format')
  }
  const channels = header.color === 6 ? 4 : 3
  const stride = header.width * channels
  const raw = inflateSync(Buffer.concat(chunks))
  const pixels = Buffer.alloc(header.height * stride)
  for (let y = 0; y < header.height; y++) {
    const filter = raw[y * (stride + 1)]
    const start = y * (stride + 1) + 1
    const row = y * stride
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[row + x - channels] : 0
      const b = y > 0 ? pixels[row - stride + x] : 0
      const c = y > 0 && x >= channels ? pixels[row - stride + x - channels] : 0
      const value = raw[start + x]
      const predicted =
        filter === 1
          ? a
          : filter === 2
            ? b
            : filter === 3
              ? (a + b) >> 1
              : filter === 4
                ? paeth(a, b, c)
                : 0
      pixels[row + x] = (value + predicted) & 255
    }
  }
  return { width: header.width, height: header.height, channels, pixels }
}

function changedPixels(first, second) {
  const a = decodePng(first)
  const b = decodePng(second)
  if (a.width !== b.width || a.height !== b.height) return a.width * a.height
  let count = 0
  for (let index = 0; index < a.width * a.height; index++) {
    let difference = 0
    for (let channel = 0; channel < 3; channel++) {
      difference = Math.max(
        difference,
        Math.abs(a.pixels[index * a.channels + channel] - b.pixels[index * b.channels + channel]),
      )
    }
    if (difference > 8) count++
  }
  return count
}

function hues(image) {
  const { width, height, channels, pixels } = decodePng(image)
  const seen = new Map()
  for (let at = 0; at < width * height * channels; at += channels) {
    const [r, g, b] = [pixels[at], pixels[at + 1], pixels[at + 2]]
    const high = Math.max(r, g, b)
    const range = high - Math.min(r, g, b)
    if (range < 48) continue
    const turn =
      high === r ? (g - b) / range : high === g ? 2 + (b - r) / range : 4 + (r - g) / range
    const hue = Math.floor(((turn + 6) % 6) * 2)
    seen.set(hue, (seen.get(hue) ?? 0) + 1)
  }
  return [...seen.values()].filter((count) => count > 20).length
}

class Failure extends Error {}

function refuseWebgl() {
  const getContext = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    return type === 'webgl2' || type === 'webgl' ? null : getContext.call(this, type, ...rest)
  }
}

const answerLimit = 60000

async function becomes(page, check, argument) {
  let timer
  const hung = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Failure('page did not answer')), answerLimit)
  })
  try {
    if (await Promise.race([page.evaluate(check, argument), hung])) return true
  } finally {
    clearTimeout(timer)
  }
  return page.waitForFunction(check, argument, { timeout: 10000, polling: 50 }).then(
    () => true,
    () => false,
  )
}

async function drawnPixels(page) {
  const rect = await page.evaluate(() => {
    const canvas = window.__harness.canvas()
    canvas.scrollIntoView({ block: 'center', inline: 'center' })
    const box = canvas.getBoundingClientRect()
    return { x: box.left, y: box.top, width: box.width, height: box.height }
  })
  const clip = {
    x: Math.max(0, Math.floor(rect.x)),
    y: Math.max(0, Math.floor(rect.y)),
    width:
      Math.min(viewport.width, Math.floor(rect.x + rect.width)) - Math.max(0, Math.floor(rect.x)),
    height:
      Math.min(viewport.height, Math.floor(rect.y + rect.height)) - Math.max(0, Math.floor(rect.y)),
  }
  if (clip.width <= 0 || clip.height <= 0) throw new Failure('canvas has no visible area')
  await page.evaluate(() => window.__harness.frames(2))
  const shown = await page.screenshot({ clip })
  await page.evaluate(() => {
    window.__harness.canvas().style.visibility = 'hidden'
    return window.__harness.frames(2)
  })
  const hidden = await page.screenshot({ clip })
  await page.evaluate(() => {
    window.__harness.canvas().style.visibility = ''
    return window.__harness.frames(2)
  })
  return changedPixels(shown, hidden)
}

async function keepsColors(page) {
  const box = await page.evaluate(() => {
    const { left, top, width, height } = window.__harness.canvas().getBoundingClientRect()
    return { x: left, y: top, width, height }
  })
  const drawn = hues(await page.screenshot({ clip: box }))
  if (drawn < 4) throw new Failure(`forced colors leave ${drawn} hues in the graph`)
  const swatches = await page.evaluate(() => {
    const nodes = document.querySelectorAll('[data-graph-legend] [data-item] > :first-child')
    return new Set([...nodes].map((node) => getComputedStyle(node).backgroundColor)).size
  })
  if (swatches < 4) throw new Failure(`forced colors leave ${swatches} colors in the legend`)
}

async function wheelZooms(page) {
  const zoomed = async (before) => {
    const moved = (zoom) =>
      window.__harness.hinted || Math.abs(window.graph.store.get().view.zoom / zoom - 1) > 0.01
    if (!(await becomes(page, moved, before))) return false
    return page.evaluate((zoom) => window.graph.store.get().view.zoom !== zoom, before)
  }
  await page.evaluate(() => {
    window.__harness.hinted = false
    window.graph.on('zoomhint', () => {
      window.__harness.hinted = true
    })
  })
  let start = await page.evaluate(() => window.__harness.spot())
  if (!start) throw new Failure('no free point on the canvas')
  await page.mouse.move(start.x, start.y)
  await page.mouse.wheel(0, -240)
  if (await zoomed(start.zoom)) return
  if (!(await page.evaluate(() => window.__harness.hinted))) throw new Failure('wheel did not zoom')
  start = await page.evaluate(() => window.__harness.spot())
  await page.mouse.move(start.x, start.y)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -240)
  await page.keyboard.up('Control')
  await page.evaluate(() => {
    window.__harness.hinted = false
  })
  if (!(await zoomed(start.zoom))) throw new Failure('control and wheel did not zoom')
}

async function neighborsFollow(page, point, key) {
  await page.evaluate((dragged) => {
    window.__harness.followed = 0
    window.graph.on('positionchange', ({ origin, positions }) => {
      if (origin !== 'drag') return
      const others = [...positions.keys()].filter((moved) => moved !== dragged).length
      window.__harness.followed = Math.max(window.__harness.followed, others)
    })
  }, key)
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 60, point.y + 30, { steps: 8 })
  await page.evaluate(() => window.__harness.frames(4))
  await page.mouse.up()
  if (!(await becomes(page, () => window.__harness.followed > 0))) {
    throw new Failure('no node followed the elastic drag')
  }
}

async function previewTakesFocus(page, name) {
  const option = name === 'webkit' && platform() === 'darwin' ? 'Alt+' : ''
  const tab = `${option}Tab`
  const back = `${option}Shift+Tab`
  const open = async (step) => {
    await page.evaluate(() => window.graph.focus.set({ kind: 'node', key: 'north' }))
    if (!(await becomes(page, () => window.preview.store.state.target?.key === 'north'))) {
      throw new Failure(`${step}: the focus did not open the preview`)
    }
  }
  const press = async (key, where, shown) => {
    await page.keyboard.press(key)
    const state = await page.evaluate(async () => {
      await new Promise((done) => setTimeout(done, 600))
      let active = document.activeElement
      while (active.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
      return {
        where: active.closest('.preview')
          ? 'preview'
          : active === window.graph.element
            ? 'graph'
            : 'page',
        shown: window.preview.store.state.target !== null,
      }
    })
    if (state.where !== where || state.shown !== shown) {
      throw new Failure(
        `${key}: the focus is on the ${state.where}, preview ${state.shown ? 'open' : 'closed'}`,
      )
    }
  }
  await open('enter')
  await press(tab, 'preview', true)
  await press(back, 'graph', true)
  await press(tab, 'preview', true)
  await press(tab, 'preview', true)
  await press(tab, 'page', false)
  await open('leave')
  await press(back, 'page', false)
  await open('escape')
  await press(tab, 'preview', true)
  await press('Escape', 'graph', false)
  await page.evaluate(() => {
    window.graph.focus.set(null)
    window.graph.selection.set({ nodes: ['south'] })
  })
  await open('escape on the graph')
  await press('Escape', 'graph', false)
  await page.evaluate(() => window.graph.focus.set(null))
  await clickOpensPreview(page)
}

async function clickOpensPreview(page) {
  const opened = (key) => window.preview.store.state.target?.key === key
  const kept = await page.evaluate(() => window.graph.selection.get().nodes.join())
  if (kept !== 'south') throw new Failure('Escape on the preview also cleared the selection')
  const at = await page.evaluate(() => window.__harness.locate('north'))
  await page.mouse.click(at.x, at.y)
  if (!(await becomes(page, opened, 'north'))) throw new Failure('a click did not open the preview')
  await page.evaluate(() => window.__harness.frames(2))
  const title = await page.locator('.preview strong').boundingBox()
  await page.mouse.click(title.x + title.width / 2, title.y + title.height / 2)
  await page.waitForTimeout(600)
  if (!(await page.evaluate(opened, 'north'))) {
    throw new Failure('a press inside the preview closed it')
  }
  await page.evaluate(() => {
    window.preview.close()
    window.graph.selection.clear()
  })
}

async function focusKeepsLabel(page, key) {
  const clip = await page.evaluate(async (node) => {
    const { graph } = window
    const view = graph.view.get()
    graph.view.set({ ...graph.positions.get(node), zoom: 0.3 })
    graph.selection.set({ nodes: [node] })
    await window.__harness.frames(2)
    window.__harness.before = view
    const { left, top } = window.__harness.canvas().getBoundingClientRect()
    const { x, y } = graph.view.toScreen(graph.positions.get(node))
    return { x: Math.round(left + x) + 24, y: Math.round(top + y) + 6, width: 24, height: 24 }
  }, key)
  await page.waitForTimeout(300)
  const selected = await page.screenshot({ clip })
  await page.evaluate((node) => window.graph.focus.set({ kind: 'node', key: node }), key)
  await page.waitForTimeout(300)
  const focused = await page.screenshot({ clip })
  await page.evaluate(() => {
    window.graph.focus.set(null)
    window.graph.selection.clear()
    window.graph.view.set(window.__harness.before)
    return window.__harness.frames(2)
  })
  const drawn = changedPixels(selected, focused)
  if (drawn < 20) throw new Failure(`the focus on a selected node draws ${drawn} label pixels`)
}

async function focusStaysVisible(page, key) {
  const { clip, selected } = await page.evaluate(async (node) => {
    const { graph, __harness: harness } = window
    harness.before = graph.view.get()
    const selected = node === 'n0' ? 'n1' : 'n0'
    graph.view.set({ ...graph.positions.get(node), zoom: 2 })
    graph.focus.set({ kind: 'node', key: node })
    await harness.frames(2)
    const { x, y } = harness.locate(node)
    return { selected, clip: { x: x - 60, y: y - 60, width: 120, height: 160 } }
  }, key)
  await page.waitForTimeout(300)
  const alone = await page.screenshot({ clip })
  await page.evaluate((node) => {
    window.graph.selection.set({ nodes: [node] })
    window.fade(true)
  }, selected)
  await page.waitForTimeout(300)
  const amongFaded = await page.screenshot({ clip })
  await page.evaluate(() => {
    window.fade(false)
    window.graph.focus.set(null)
    window.graph.selection.clear()
    window.graph.view.set(window.__harness.before)
    return window.__harness.frames(2)
  })
  const lost = changedPixels(alone, amongFaded)
  if (lost > 2000) throw new Failure(`the focused node fades with the others on ${lost} pixels`)
}

async function cornersKeepWidth(page, width) {
  const [line, arrow] = await page.evaluate(async (width) => {
    const { graph, __harness: harness } = window
    graph.positions.set([
      ['n0', { x: 0, y: 0 }],
      ['n1', { x: 120, y: 120 }],
    ])
    graph.view.set({ x: 60, y: 60, zoom: 3 })
    await graph.settled()
    await harness.frames(2)
    const from = harness.locate('n0')
    const to = harness.locate('n1')
    return [
      { x: from.x - 20, y: from.y + 60, width: 40, height: 110 },
      { x: to.x - 3 * width, y: to.y - 80, width: 6 * width, height: 64 },
    ]
  }, width)
  const rowsOf = async (clip) => {
    const { channels, pixels } = decodePng(await page.screenshot({ clip }))
    return Array.from({ length: clip.height }, (_, y) =>
      Array.from({ length: clip.width }, (_, x) => x).filter((x) => {
        const at = (y * clip.width + x) * channels
        return [0, 1, 2].some((channel) => Math.abs(pixels[at + channel] - pixels[channel]) > 60)
      }),
    )
  }
  const widths = (await rowsOf(line)).map((row) => row.length)
  const thinnest = Math.min(...widths)
  if (Math.abs(thinnest - width) > 1 || Math.max(...widths) > width + 1) {
    throw new Failure(
      `a line ${width} wide measures ${thinnest} to ${Math.max(...widths)} by its corner`,
    )
  }
  const heads = (await rowsOf(arrow)).filter((row) => row.length > width + 2)
  const lean = heads.map((row) => Math.abs((row[0] + row.at(-1) + 1) / 2 - arrow.width / 2))
  if (heads.length < width || Math.max(...lean) > 1) {
    throw new Failure(`an arrowhead leans by ${Math.max(0, ...lean)} pixels past a corner`)
  }
}

async function visitPng(browser, name, suite, entry) {
  const id = `${suite.name}/${entry.name}`
  const errors = []
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  await isolate(context)
  const page = await context.newPage()
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(`uncaught: ${error.message}`))
  const started = performance.now()
  const result = { id, browser: name, status: 'pass', reason: '', drawn: 0, warnings: [], time: 0 }
  try {
    await page.goto(`${servers.get(suite.directory).origin}${entry.path}`, { waitUntil: 'load' })
    await page
      .waitForFunction(() => window.__png?.done === true, null, { timeout: 120000, polling: 200 })
      .catch(() => {
        throw new Failure('the PNG exports did not finish')
      })
    const results = await page.evaluate(() => window.__png.results)
    for (const { where, pixels, error } of results) {
      if (error) {
        const refused =
          where === 'worker' &&
          name === 'webkit' &&
          platform() === 'linux' &&
          error.name === 'NotSupportedError'
        if (!refused) throw new Failure(`${where}: ${error.name}: ${error.message}`)
      } else if (pixels !== 0) {
        throw new Failure(`${where}: ${pixels} pixels differ from the mounted graph`)
      }
    }
    if (errors.length > 0) throw new Failure(`console: ${errors[0]}`)
  } catch (error) {
    result.status = 'fail'
    result.reason = error instanceof Failure ? error.message : String(error?.message ?? error)
  }
  result.errors = errors
  result.time = Math.round(performance.now() - started)
  await context.close()
  return result
}

async function visit(browser, name, suite, entry) {
  if (entry.png) return visitPng(browser, name, suite, entry)
  const id = `${suite.name}/${entry.name}`
  const expect = expectations[id] ?? {}
  const folder = join(out, name)
  const file = id.replace('/', '-')
  const errors = []
  const warnings = []
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, ...entry.media })
  await isolate(context)
  await context.addInitScript(install)
  if (entry.webgl === false) await context.addInitScript(refuseWebgl)
  const page = await context.newPage()
  page.on('console', (message) => {
    const text = message.text()
    if (message.type() === 'error') {
      if (
        !allowedErrors.some((allowed) => allowed.browser === name && allowed.pattern.test(text))
      ) {
        errors.push(text)
      }
    } else if (message.type() === 'warning') warnings.push(text)
  })
  page.on('pageerror', (error) => errors.push(`uncaught: ${error.message}`))
  const started = performance.now()
  const result = { id, browser: name, status: 'pass', reason: '', drawn: 0, warnings, time: 0 }
  try {
    await page.goto(`${servers.get(suite.directory).origin}${entry.path}`, { waitUntil: 'load' })
    await page
      .waitForFunction(() => window.__harness.ready(), null, { timeout: 60000, polling: 100 })
      .catch(() => {
        throw new Failure('no graph mounted')
      })
    result.ready = Math.round(performance.now() - started)
    if (!(await page.evaluate((limit) => window.__harness.settle(limit), 45000))) {
      throw new Failure('layout did not settle')
    }
    result.settled = Math.round(performance.now() - started)
    await page.evaluate(() => window.__harness.frames(3))
    await page.waitForTimeout(300)
    mkdirSync(folder, { recursive: true })
    await page.screenshot({ path: join(folder, `${file}.png`) })
    if (entry.webgl === false) {
      const drawable = await page.evaluate(async () => {
        await window.graph.drawn()
        return window.graph.store.get().drawable
      })
      if (drawable !== false) throw new Failure('the store does not read drawable: false')
    } else {
      result.drawn = await drawnPixels(page)
      if (result.drawn < 100) throw new Failure(`canvas draws ${result.drawn} pixels`)
    }
    if (entry.media?.forcedColors === 'active') await keepsColors(page)
    if (expect.preview) await previewTakesFocus(page, name)
    if (expect.focusLabel) {
      await focusKeepsLabel(page, expect.focusLabel)
      await focusStaysVisible(page, expect.focusLabel)
    }
    if (expect.cornerWidth) await cornersKeepWidth(page, expect.cornerWidth)
    const node = await page.evaluate(() => window.__harness.find())
    if (!node) throw new Failure('no node to point at')
    let point = node
    await page.mouse.move(point.x, point.y, { steps: 2 })
    for (let attempt = 0; attempt < 4; attempt++) {
      await page.evaluate(() => window.__harness.frames(2))
      const next = await page.evaluate((key) => window.__harness.locate(key), node.key)
      if (!next || (next.x === point.x && next.y === point.y)) break
      point = next
      await page.mouse.move(point.x, point.y)
    }
    if (!(await becomes(page, (key) => window.graph.store.get().hovered?.key === key, node.key))) {
      throw new Failure('hover did not pick the node')
    }
    if (expect.select !== false) {
      for (let attempt = 0; attempt < 4; attempt++) {
        await page.evaluate(() => window.__harness.frames(2))
        const next = await page.evaluate((key) => window.__harness.locate(key), node.key)
        if (!next || (next.x === point.x && next.y === point.y)) break
        point = next
        await page.mouse.move(point.x, point.y, { steps: 2 })
      }
      await page.mouse.click(point.x, point.y)
      if (
        !(await becomes(
          page,
          (key) => window.graph.store.get().selection.nodes.includes(key),
          node.key,
        ))
      ) {
        throw new Failure('click did not select the node')
      }
    }
    if (expect.elastic) await neighborsFollow(page, point, node.key)
    await wheelZooms(page)
    if (errors.length > 0) throw new Failure(`console: ${errors[0]}`)
  } catch (error) {
    result.status = 'fail'
    result.reason =
      error instanceof Failure
        ? error.message
        : String(error?.message ?? error)
            .split('\n')[0]
            .slice(0, 160)
    if (errors.length > 0 && !result.reason.startsWith('console')) {
      result.reason += `; console: ${errors[0]}`
    }
    mkdirSync(folder, { recursive: true })
    await page.screenshot({ path: join(folder, `${file}-failure.png`) }).catch(() => {})
  }
  result.errors = errors
  result.time = Math.round(performance.now() - started)
  await context.close()
  return result
}

async function webgl2(browser) {
  const page = await browser.newPage()
  const info = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    if (!gl) return null
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    return debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
  })
  await page.close()
  return info
}

function every(pages, name, status, reason) {
  return pages.map(({ suite, entry }) => ({
    id: `${suite.name}/${entry.name}`,
    browser: name,
    status,
    reason,
  }))
}

async function run(name, pages) {
  const skip = expectedSkips.find(
    (entry) => entry.browser === name && entry.platform === platform(),
  )
  if (skip) return every(pages, name, 'skip', skip.reason)
  let browser
  try {
    browser = await engines[name].launch({
      headless: !options.headed,
      args: browserArgs(name, options.software),
      env: browserEnv(name),
    })
  } catch (error) {
    const lines = String(error?.message ?? error).split('\n')
    const cause = lines.find((line) => /\[err\]/.test(line) && !/headless mode/.test(line))
    const reason = `launch failed: ${(cause ?? lines[0]).replace(/^.*\[err\]\s*/, '')}`
    console.log(`${name}: ${reason}`)
    return every(pages, name, 'fail', reason)
  }
  const results = []
  try {
    const renderer = await webgl2(browser)
    console.log(`${name} ${browser.version()}: ${renderer ?? 'no WebGL2'}`)
    if (!renderer) {
      const headless = platform() === 'linux' && !process.env.DISPLAY
      return every(pages, name, 'fail', `no WebGL2 context${headless ? ' without a display' : ''}`)
    }
    const queue = [...pages]
    await Promise.all(
      Array.from({ length: workers }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          const result = await visit(browser, name, next.suite, next.entry)
          results.push(result)
          const detail = result.status === 'pass' ? `${result.time} ms` : result.reason
          console.log(`${name.padEnd(8)} ${result.status} ${result.id} (${detail})`)
        }
      }),
    )
  } finally {
    await browser.close()
  }
  return results
}

function table(results, pages) {
  const header = `| page | ${names.join(' | ')} |`
  const rule = `| --- | ${names.map(() => '---').join(' | ')} |`
  const rows = pages.map(({ suite, entry }) => {
    const id = `${suite.name}/${entry.name}`
    const cells = names.map((name) => {
      const result = results.find((item) => item.id === id && item.browser === name)
      if (!result) return ''
      return result.status === 'pass' ? 'pass' : `${result.status}: ${result.reason}`
    })
    return `| ${id} | ${cells.join(' | ')} |`
  })
  return [header, rule, ...rows].join('\n')
}

const servers = new Map()
try {
  const pages = []
  const built = new Set()
  for (const suite of suites) {
    const wanted = (options.example ?? []).length === 0
    if (
      !wanted &&
      !options.example.some((filter) => filter.startsWith(suite.name) || !filter.includes('/'))
    ) {
      continue
    }
    if (!built.has(suite.build) && (options.build || !existsSync(suite.directory))) {
      runCommand(...suite.build)
      built.add(suite.build)
    }
    for (const entry of suite.pages(suite.directory)) {
      if (matches(`${suite.name}/${entry.name}`, options.example)) pages.push({ suite, entry })
    }
    if (!servers.has(suite.directory)) servers.set(suite.directory, await serve(suite.directory))
  }
  if (pages.length === 0) throw new Error('No page matches the filter')
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const results = (await Promise.all(names.map((name) => run(name, pages)))).flat()
  const summary = table(results, pages)
  console.log(`\n${summary}\n`)
  writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 2))
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`)
  const failed = results.filter((result) => result.status === 'fail').length
  const passed = results.filter((result) => result.status === 'pass').length
  console.log(`${passed} passed, ${failed} failed, ${results.length - passed - failed} skipped`)
  process.exitCode = failed > 0 ? 1 : 0
} finally {
  for (const { server } of servers.values()) server.close()
}
