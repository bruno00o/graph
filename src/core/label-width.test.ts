import { describe, expect, it } from 'vitest'
import { secondaryFactor } from './label-metrics'
import { cutText, estimateTextWidth, labelWidth, type TextWidth } from './label-width'
import { textUnits as units } from './text-units'

const calls: string[] = []
const measure: TextWidth = (text, weight) => {
  calls.push(text)
  let width = 0
  for (const char of text)
    width += char === '…' ? 1 : char === ' ' ? 0.25 : weight >= 500 ? 0.5 : 0.4
  return width
}

describe('labelWidth', () => {
  it('measures the widest line in pixels', () => {
    expect(labelWidth(measure, 'abcd', null, 500, null, 0, 12)).toBeCloseTo(24, 6)
    expect(labelWidth(measure, 'ab\nabcdef', null, 500, null, 0, 12)).toBeCloseTo(36, 6)
    expect(labelWidth(measure, 'abcd', null, 500, null, 0, 20)).toBeCloseTo(40, 6)
  })

  it('measures the secondary line smaller and in normal weight', () => {
    const width = labelWidth(measure, 'ab', 'abcdefghij', 500, null, 0, 12)
    expect(width).toBeCloseTo(10 * 0.4 * secondaryFactor * 12, 6)
  })

  it('cuts a line to the maximum width with an ellipsis, as the atlas does', () => {
    const width = labelWidth(measure, 'abcdefgh ijk', null, 500, null, 30, 12)
    expect(width).toBeLessThanOrEqual(30)
    expect(calls).toContain('abc…')
    const spaced = labelWidth(measure, 'ab cdefgh', null, 500, null, 27, 12)
    expect(spaced).toBeCloseTo(24, 6)
    expect(calls).toContain('ab…')
  })

  it('never cuts inside a group of characters', () => {
    calls.length = 0
    const measured: TextWidth = (text) => (text === '…' ? 1 : [...units(text)].length)
    labelWidth(
      (text, weight, font) => {
        calls.push(text)
        return measured(text, weight, font)
      },
      'a👍🏽b👩‍💻cd',
      null,
      500,
      null,
      50,
      10,
    )
    expect(calls).toContain('a👍🏽b👩‍💻…')
  })

  it('cuts a line read from right to left on the width of the whole line', () => {
    const joined: TextWidth = (text) => text.length * 0.5 + (text.endsWith('ל…') ? 0.5 : 0)
    expect(cutText(joined, 'שלום עולם', 500, null, 2)).toBe('שלו…')
    expect(cutText(joined, 'שלום עולם', 500, null, 1.6)).toBe('ש…')
  })

  it('estimates one character for a group', () => {
    expect(estimateTextWidth('e\u0301', 500, null)).toBeCloseTo(0.6, 6)
    expect(estimateTextWidth('👩‍💻', 500, null)).toBeCloseTo(0.6, 6)
  })

  it('estimates a width without a measure', () => {
    expect(estimateTextWidth('abc', 500, null)).toBeCloseTo(1.8, 6)
    expect(labelWidth(estimateTextWidth, 'abcd', null, 500, null, 0, 10)).toBeCloseTo(24, 6)
  })
})
