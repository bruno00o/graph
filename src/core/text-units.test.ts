import { afterEach, describe, expect, it, vi } from 'vitest'

const load = async () => {
  vi.resetModules()
  return (await import('./text-units')).textUnits
}

afterEach(() => vi.unstubAllGlobals())

describe('textUnits', () => {
  it('returns a text with nothing to group as it is', async () => {
    const textUnits = await load()
    for (const text of ['', 'Forêt Éloïse', '节点 名称', 'Ελλάδα', 'Note 😀', 'שלום', '한국어']) {
      expect(textUnits(text)).toBe(text)
    }
  })

  it('composes the accents written apart', async () => {
    const textUnits = await load()
    for (const text of ['Forêt Éloïse', 'Tiếng Việt', '한국어', 'ガギグ']) {
      expect(textUnits(text.normalize('NFD'))).toEqual(Array.from(text))
    }
  })

  it('keeps together an accent that has no composed form', async () => {
    const textUnits = await load()
    expect(textUnits('m\u0303n')).toEqual(['m\u0303', 'n'])
    expect(textUnits('שָׁלוֹם')).toHaveLength(4)
  })

  it('keeps an emoji of several characters whole', async () => {
    const textUnits = await load()
    for (const emoji of ['👩‍💻', '👨‍👩‍👧', '🇫🇷', '👍🏽', '❤️', '1️⃣', '🏴󠁧󠁢󠁥󠁮󠁧󠁿']) {
      expect(textUnits(`a${emoji}b`)).toEqual(['a', emoji, 'b'])
    }
    expect(textUnits('🇫🇷🇧🇪')).toEqual(['🇫🇷', '🇧🇪'])
  })

  it('takes apart a group the font draws side by side', async () => {
    const textUnits = await load()
    const width = (unit: string) => (unit === '👩‍💻' ? 2.6 : 1.3)
    expect(textUnits('a👩‍💻🇫🇷', width)).toEqual(['a', '👩', '\u200d', '💻', '🇫🇷'])
  })

  it('still composes the accents without Intl.Segmenter', async () => {
    vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined })
    const textUnits = await load()
    expect(textUnits('Forêt'.normalize('NFD'))).toEqual(Array.from('Forêt'))
  })
})
