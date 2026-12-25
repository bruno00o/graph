import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { darkPlaneTokens, lightPlaneTokens } from '../tilt/tokens'
import { darkTheme } from './dark-tokens'
import { lightTheme } from './tokens'

interface Block {
  readonly selector: string
  readonly media: string | null
  readonly declarations: ReadonlyMap<string, string>
}

function parse(source: string): Block[] {
  const blocks: Block[] = []
  const rule = /([^{}]+)\{([^{}]*)\}|@media([^{]+)\{|\}/g
  let media: string | null = null
  for (const match of source.matchAll(rule)) {
    if (match[3] !== undefined) media = match[3].trim()
    else if (match[1] === undefined) media = null
    else {
      const declarations = new Map<string, string>()
      for (const line of (match[2] ?? '').split(';')) {
        const at = line.indexOf(':')
        if (at > 0) declarations.set(line.slice(0, at).trim(), line.slice(at + 1).trim())
      }
      blocks.push({ selector: match[1].replace(/\s+/g, ' ').trim(), media, declarations })
    }
  }
  return blocks
}

const blocks = parse(readFileSync(new URL('./theme.css', import.meta.url), 'utf8'))

function find(selectors: string, media: string | null = null): Block {
  const selector = `:where(${selectors})`
  const block = blocks.find((entry) => entry.selector === selector && entry.media === media)
  if (!block) throw new Error(`missing block ${selector}`)
  return block
}

const light = find(':root, .light, [data-theme="light"]')
const dark = find('.dark, [data-theme="dark"]')
const forced = find(
  ':root, .light, .dark, [data-theme="light"], [data-theme="dark"]',
  '(forced-colors: active)',
)
const system = find(':root:not(.light):not([data-theme="light"])', '(prefers-color-scheme: dark)')

describe('theme.css', () => {
  it('gives no selector any weight, so the styles of the page win in any order', () => {
    expect(blocks.map(({ selector }) => selector)).toEqual(
      blocks.map(() => expect.stringMatching(/^:where\([^()]*(\([^()]*\)[^()]*)*\)$/)),
    )
  })

  it('forces each theme on any element, inside the other one', () => {
    expect(light.declarations.get('color-scheme')).toBe('light')
    expect(dark.declarations.get('color-scheme')).toBe('dark')
  })

  it('repeats the dark tokens for the system preference without drift', () => {
    expect([...system.declarations]).toEqual([...dark.declarations])
  })

  it('sets the same tokens in the light and dark themes', () => {
    expect([...dark.declarations.keys()].sort()).toEqual([...light.declarations.keys()].sort())
  })

  it('matches the light fallbacks used when the stylesheet is missing', () => {
    for (const [name, value] of Object.entries({ ...lightTheme, ...lightPlaneTokens })) {
      expect(light.declarations.get(`--graph-${name}`)).toBe(value)
    }
  })

  it('matches the dark tokens of a graph without a page', () => {
    const declared = [...dark.declarations].filter(([name]) => name.startsWith('--graph-'))
    expect(Object.fromEntries(declared.map(([name, value]) => [name.slice(8), value]))).toEqual({
      ...darkTheme,
      ...darkPlaneTokens,
    })
  })

  it('keeps the font out of the light block so a nested light theme keeps an override', () => {
    expect(light.declarations.has('--graph-font')).toBe(false)
    expect(find(':root').declarations.has('--graph-font')).toBe(true)
  })

  it('draws every token but the categories in system colors when colors are forced', () => {
    const tokens = [...light.declarations.keys()].filter((name) => name.startsWith('--graph-'))
    const structural = tokens.filter((name) => !name.startsWith('--graph-cat-'))
    expect([...forced.declarations.keys()].sort()).toEqual([...structural, 'color-scheme'].sort())
    for (const name of structural) {
      expect(forced.declarations.get(name)).toMatch(
        /(Canvas|CanvasText|Highlight|HighlightText|transparent)\b.* !important$/,
      )
    }
  })

  it('takes the categories of the system scheme when colors are forced, whatever the page', () => {
    const categories = (block: Block) =>
      [...block.declarations].filter(([name]) => name.startsWith('--graph-cat-'))
    const inLight = find(
      '.dark, [data-theme="dark"]',
      '(forced-colors: active) and (prefers-color-scheme: light)',
    )
    const inDark = find(
      ':root, .light, [data-theme="light"]',
      '(forced-colors: active) and (prefers-color-scheme: dark)',
    )
    expect([...inLight.declarations]).toEqual(categories(light))
    expect([...inDark.declarations]).toEqual(categories(dark))
  })
})
