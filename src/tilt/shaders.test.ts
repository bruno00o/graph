import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  badgeFragment,
  badgeVertex,
  clippedEdgeFragment,
  curveVertex,
  edgeVertex,
  header,
  jointedEdgeFragment,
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
  ['header', header, 'b7e6d3b13ae0e54451072507e817d55fe0b28756324326726ba7290696b9a8d0'],
  ['nodeVertex', nodeVertex, '60687a40f5715b49a3141bf88e9d2a99386c9e3ad999bccc805c8f62769e3ecd'],
  [
    'nodeFragment',
    nodeFragment,
    '13cb42eacf6f71d4ef9a7c27211b5c7a69533c84395a65bc0fbb499de2439820',
  ],
  ['edgeVertex', edgeVertex, '0ab95ccd1d34e1edfa82b487ba20ec3846b6c8bb150d936f2c1229c07f35f816'],
  [
    'clippedEdgeFragment',
    clippedEdgeFragment,
    '8fccbe86316657a6d78f558c4c2721bbe0409edd8c261c53a42adcabe1701076',
  ],
  [
    'jointedEdgeFragment',
    jointedEdgeFragment,
    '8a19a5f3d0190ea947c34aaadfe0512f5b7bcc1142a16460593c0d6ea933a65a',
  ],
  ['curveVertex', curveVertex, '0e52544966e9e3466b976d713fe4f8007816d7909ea77398f13536ca3eb3278a'],
  ['labelVertex', labelVertex, 'a52381513e75e252a9ca04f250f2086c30c413eb477ee616d1fa8341fc65da26'],
  [
    'labelVertexOf(false)',
    labelVertexOf(false),
    '8cd12bd87cf7ecbd2075672a93bd30cbbcf5435ac94b1d010f5a3dcf00675ae6',
  ],
  [
    'labelFragment',
    labelFragment,
    'ac1f0c9c33a46cb6d1222755df0bfdbe7cba53b6b32b9ef01ff95f0060aedc4a',
  ],
  ['badgeVertex', badgeVertex, '316f3a1a53ae11986a6e1363ba1f8ea7752297ca51039e249181b3237d472a61'],
  [
    'badgeFragment',
    badgeFragment,
    'c2ec9e0329f464611227d850a842f17e480f932f7111814a3a620e319554daf0',
  ],
  [
    'waypointVertex',
    waypointVertex,
    '79536df4cc870063d917fbc121e2128e25d2534750a8b948ec5becc7f883d0a0',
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
