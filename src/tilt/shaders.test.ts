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
  ['header', header, 'a5418901c7da938e048d10c380b0fc0e49f2979fe858fb0761cc517e6cf5a3e4'],
  ['nodeVertex', nodeVertex, '9e5ad88d542f37050318b57c938bd6653243deba799245b3e6eadd9d7764ae18'],
  [
    'nodeFragment',
    nodeFragment,
    '82b98c3bf4e074f4f8a300b82631fdb81fcba86428eddb390df7bea4adf40ce9',
  ],
  ['edgeVertex', edgeVertex, '474f8dc4518852c5579deedb1ababb8a4cc7eacef7333ebcdd888b3cbd2563fc'],
  [
    'clippedEdgeFragment',
    clippedEdgeFragment,
    '2d9838de395c4adf2b7272f3ac99d27f331896b277ddcdeb1213f1c4617b873f',
  ],
  ['curveVertex', curveVertex, '950ed7e12324d0ea85ba2aa6a13af474fa8cf91835b8e1624f27eb48f44466ea'],
  ['labelVertex', labelVertex, '6cf7eb93b541758e93bd7cb25becc21f8fc4183bcb2d75305085fde2f6a6e9bb'],
  [
    'labelVertexOf(false)',
    labelVertexOf(false),
    'fd95bb26f528c556caca8686cd6a9b1c1305daf02a5872276680dab7ef8331f9',
  ],
  [
    'labelFragment',
    labelFragment,
    '5739f7f2d61957e370aa4b361f437775611404d316a550dbd9f97a12f584e820',
  ],
  ['badgeVertex', badgeVertex, 'd99ac6a9861258e0fdfdb6baba0a28c5e4b6af37490c8e5390f5750a22a66c3e'],
  [
    'badgeFragment',
    badgeFragment,
    '4eebf7433af4981ea682cac36384fa45310c5aa87eff6795ef01e4289413dd97',
  ],
  [
    'waypointVertex',
    waypointVertex,
    'ddce4f4c31227581c6ed6bb86c42657772e05b231b3d5b3220e38eb9fa246258',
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
