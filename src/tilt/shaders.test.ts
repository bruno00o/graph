import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  badgeFragment,
  badgeVertex,
  clippedEdgeFragment,
  curveVertex,
  edgeVertex,
  header,
  labelFragment,
  labelVertex,
  labelVertexOf,
  nodeFragment,
  nodeVertex,
} from '../webgl/shaders'
import { waypointVertex } from '../webgl/waypoint-shaders'
import { planeFragment, planeVertex } from './plane-shaders'
import { tiltHeader, tiltShader } from './shaders'

const cases: readonly (readonly [string, string, string])[] = [
  ['header', header, '84bb7a999c18f1b8efa314d01f293c6861919dbf5e329fb4a90d6e4132ca62cc'],
  ['nodeVertex', nodeVertex, '141b1dfc3b79ec3839d33bbc4bfc8abb914f7deb9a68c511548103bcddea91b4'],
  [
    'nodeFragment',
    nodeFragment,
    'ec992517ab738a61158ca9bd403099ec7ff6e923541103b420797f8fc3b5c2e1',
  ],
  ['edgeVertex', edgeVertex, 'ec87ebee71c8b3175e4941df007689267eedf3e4d3b2578c8839de510a7515e2'],
  [
    'clippedEdgeFragment',
    clippedEdgeFragment,
    'c3257aba5ebac2cf686955c5dc2809915eee9bd7b628ca41bfd16e2bc209ff6b',
  ],
  ['curveVertex', curveVertex, '50b6c8e17b0bbe226658c7ac9da12fea5f78eca61ace476b5c95a2bb6a277b11'],
  ['labelVertex', labelVertex, 'd7688daf89ea52c60c56240440fe410971857ff266eb3ce68caa558fa4d51a39'],
  [
    'labelVertexOf(false)',
    labelVertexOf(false),
    '15181f4389d03f037e9ca1e36c54232b1be6e7f18ec4b16cd59c57fa6890d5ee',
  ],
  [
    'labelFragment',
    labelFragment,
    '200979ff455710404d93d9afa26fa4f82eebaa3de7feeac69859b396942f6fb9',
  ],
  ['badgeVertex', badgeVertex, '69a365e40fcf1c4497bfdc5217bc5527612c5119d507e4ed5cc15b9bc8c358b7'],
  [
    'badgeFragment',
    badgeFragment,
    'b6bf353d8bf0d87ed288ce0a45e0b7d0b4085943d9d173088026891bfefbf34c',
  ],
  [
    'waypointVertex',
    waypointVertex,
    '6d11e2d5a277f32926343f6eb52cf9778df9b998e2abd935f481042d46a571bc',
  ],
]

describe('tilt shaders', () => {
  it('reproduces the validated sources', () => {
    for (const [name, source, hash] of cases) {
      const actual = createHash('sha256').update(tiltShader(source)).digest('hex')
      expect(actual, name).toBe(hash)
    }
  })

  it('leaves unknown sources unchanged and gives planes the tilted header', () => {
    expect(tiltShader('unknown')).toBe('unknown')
    expect(tiltHeader).toBe(tiltShader(header))
    expect(planeVertex.startsWith(tiltHeader)).toBe(true)
    expect(planeFragment.startsWith(tiltHeader)).toBe(true)
  })
})
