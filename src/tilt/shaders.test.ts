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
  ['header', header, '9474c6df4544b1d6401ec6fd871e08d52b73a4fe6c0412b2363323019ae1a44f'],
  ['nodeVertex', nodeVertex, '2fe759c58d6c641958c4a3e61ff1140654bd2c2a57b39ad2df253b273d7f1e6f'],
  [
    'nodeFragment',
    nodeFragment,
    'bd6d4f56f9224628b1ecc3ec1da5b4f445b64ba7ca4218cbe2aa51473cf61ce6',
  ],
  ['edgeVertex', edgeVertex, '5d27944f1d97e5c68e44b11b50b3e225c67039166dcbf5d44f0e38ff6a643347'],
  [
    'clippedEdgeFragment',
    clippedEdgeFragment,
    '538acb06aed3ffc5a23e97cfcee115765fa54d48c29810152f6eebbb7750c60e',
  ],
  ['curveVertex', curveVertex, '6b1813f3e495cda690fd70792eab3692e5393dac1f484f8e8d62519a698ac5e1'],
  ['labelVertex', labelVertex, 'b2a6ab5968cd3a67050b253c773473d928a65c1543450fee3ef270c340500e21'],
  [
    'labelVertexOf(false)',
    labelVertexOf(false),
    'c949ca89ea17ee2af6d89d56c765738b0007c9b72713c881598715df5abb8caf',
  ],
  [
    'labelFragment',
    labelFragment,
    '475228ca937993a1ba2f4bf895679410082b746c9a46672e1ae083a7e25fee47',
  ],
  ['badgeVertex', badgeVertex, '9867b5614e8d74edf1edcc37964e7697c16f1e70611b90bed0c045b9896e91ee'],
  [
    'badgeFragment',
    badgeFragment,
    '61c16e8ed605bbbb58978f9b048be2433f07e7fd8abdf29ae95aedc7d19c6ac6',
  ],
  [
    'waypointVertex',
    waypointVertex,
    'ab143405e108fdc723067d7c908a2047c940c7fe21c551d5e0f38ae11d8f5377',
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
