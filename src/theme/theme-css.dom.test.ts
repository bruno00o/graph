import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'

const theme = readFileSync('src/theme/theme.css', 'utf8')

const { device } = (
  window as unknown as { happyDOM: { settings: { device: { prefersColorScheme: string } } } }
).happyDOM.settings

function addStyle(css: string): void {
  const style = document.createElement('style')
  style.textContent = css
  document.head.append(style)
}

function token(name: string, element: Element = document.documentElement): string {
  return getComputedStyle(element).getPropertyValue(`--graph-${name}`).trim()
}

afterEach(() => {
  document.head.replaceChildren()
  document.body.replaceChildren()
  document.documentElement.className = ''
  device.prefersColorScheme = 'light'
})

describe('theme.css after the styles of the page', () => {
  it('keeps the tokens the page sets on the root', () => {
    addStyle(':root { --graph-node: #3d5a80; --graph-font: Georgia; }')
    addStyle(theme)
    expect(token('node')).toBe('#3d5a80')
    expect(token('font')).toBe('Georgia')
    expect(token('edge')).toBe('#7f858c')
  })

  it('keeps the tokens the page sets for its dark theme', () => {
    addStyle(':root { --graph-node: #3d5a80; } .dark { --graph-node: #98c1d9; }')
    addStyle(theme)
    document.documentElement.className = 'dark'
    expect(token('node')).toBe('#98c1d9')
    expect(token('edge')).toBe('#6f757b')
  })

  it('keeps them when the system prefers a dark scheme', () => {
    device.prefersColorScheme = 'dark'
    addStyle(':root { --graph-node: #3d5a80; }')
    addStyle(theme)
    expect(token('node')).toBe('#3d5a80')
    expect(token('edge')).toBe('#6f757b')
  })

  it('still themes an element inside a page that sets its own tokens', () => {
    addStyle(':root { --graph-node: #3d5a80; }')
    addStyle(theme)
    const inner = document.createElement('div')
    inner.className = 'dark'
    document.body.append(inner)
    expect(token('node', inner)).toBe('#b7bfc7')
  })
})
