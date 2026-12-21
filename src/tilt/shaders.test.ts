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
  ['header', header, 'dbf0f9d35f73dfd077913d3d2cce42ec77361ed82eb81da3a972cd5bca97adc0'],
  ['nodeVertex', nodeVertex, '0968f7f615bd4f68658b4ac49c89bfe0c23b105404de8612b56bb9fe87d4b357'],
  [
    'nodeFragment',
    nodeFragment,
    '54c61e0e68ec17ea201b3f4deb5fefe8c3cf8e07f05edcf6d57017fb04fd86c3',
  ],
  ['edgeVertex', edgeVertex, '8f9f7d53dfec0a88a15262e1cfe19238c3e2e539cf7c01d07147ac09828262b8'],
  [
    'clippedEdgeFragment',
    clippedEdgeFragment,
    'ffa6ccc3666f63820a872f3250c9528900530abb91730331ab69af95468bedb5',
  ],
  ['curveVertex', curveVertex, '14de6cbfbf50dcdf8d5b0edc415eb472b613863e6d09324a493f50e3544cc8ab'],
  ['labelVertex', labelVertex, 'a1d084f530eb8c9706fcffeb19d434bfef4775045bade769743bb7eaac7fba9d'],
  [
    'labelVertexOf(false)',
    labelVertexOf(false),
    'f36f2dc531a472cacb768c48af653148bf4556c18400ccd0ecc294983e360d10',
  ],
  [
    'labelFragment',
    labelFragment,
    '04d1addaf87cd98f854c3b359c7b8f8863d2c4ab98d35cb424a92e10b02c87a8',
  ],
  ['badgeVertex', badgeVertex, '04ef07382321dc9dbca3db40abe76129496c6ea17adb339530e4f6c270e194a8'],
  [
    'badgeFragment',
    badgeFragment,
    '343075b1ea4751edef8933dfc3378a7f28c9988714644d05a6d4cc172ce15086',
  ],
  [
    'waypointVertex',
    waypointVertex,
    '7acc51b70fad076927d5f45578b673b5b7231525cdc98c4a56c75550b9ec12ec',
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
