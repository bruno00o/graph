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
  ['header', header, '0fa52c1a5dfd154508262da1f8566ff9c29103f442efbd076f6bc5cd17420933'],
  ['nodeVertex', nodeVertex, 'b11048daa371255043ed28753b92ed1e62c59f953b713d4689e2e0221ed14b3a'],
  [
    'nodeFragment',
    nodeFragment,
    'c02a718d25b99b014942f0644e0167468c0428664131f35b7cb70fcfa5a4b276',
  ],
  ['edgeVertex', edgeVertex, '69e16099d1c0f34997f4a3bdb0c8487930c25b077cdfe4b363651e8fddfd9e35'],
  [
    'clippedEdgeFragment',
    clippedEdgeFragment,
    '439fa00e7ee6fd87c01817146fcfc79dd0ebd9f7ead8e1ccde9e182edcbdfd62',
  ],
  [
    'jointedEdgeFragment',
    jointedEdgeFragment,
    'c98ba3cae8a5817335ba41f460cb60ca749345c6a59812bb1db7e53d546947fc',
  ],
  ['curveVertex', curveVertex, '29c2362290fc72202b1c65a354ce145f7fed57f0fd8cd043d78b39631cc4ee1c'],
  ['labelVertex', labelVertex, 'f176ce1be91a2db6feb515b3c34f82d924260a7d3dd9fae0c40ed5d0069245b6'],
  [
    'labelVertexOf(false)',
    labelVertexOf(false),
    '108bdf3648b258257222d95c5169cb052cc49fd4b4c8d174f966538f412c7004',
  ],
  [
    'labelFragment',
    labelFragment,
    'b4a142dbe97388ae78366155c9225c2661c0f8de7ce075dde53ac94845f08033',
  ],
  ['badgeVertex', badgeVertex, 'ba5a41912780b41cdaab14af268c42d2a0b012b34fabfadf655991e1ab97f21d'],
  [
    'badgeFragment',
    badgeFragment,
    'e3c34b2f3e39502ed34c8de91e4c2b5ff6a3c2540b84b17eb05b6b89c2cdc7f3',
  ],
  [
    'waypointVertex',
    waypointVertex,
    '7c51ec395102ef08358e7e7ddaad2b14ebc5d257846053339cce0e781a0d2956',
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
