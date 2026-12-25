import { fixedCross, fixedFlag } from '../webgl/bundle-glsl'
import { hullGlyph, planeGlyph } from '../webgl/glyph-attributes'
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

type ShaderKind = 'node' | 'edge' | 'curve' | 'label' | 'badge' | 'waypoint' | 'common'

const kinds = new Map<string, ShaderKind>([
  [header, 'common'],
  [nodeVertex, 'node'],
  [nodeFragment, 'common'],
  [edgeVertex, 'edge'],
  [clippedEdgeFragment, 'common'],
  [jointedEdgeFragment, 'common'],
  [curveVertex, 'curve'],
  [labelVertex, 'label'],
  [labelVertexOf(false), 'label'],
  [labelFragment, 'common'],
  [badgeVertex, 'badge'],
  [badgeFragment, 'common'],
])

const straightened = `(tiltInfo.w != 0.0 && (path.x & ${fixedCross}u) != 0u)`

const waypointAnchor = '  vec2 here = toScreen(world);'

const tiltFunctions = `float tiltHeight(uint slot) {
  if (slot >= 128u) return 0.0;
  vec4 row = tiltHeights[slot >> 2u];
  uint part = slot & 3u;
  return part == 0u ? row.x : part == 1u ? row.y : part == 2u ? row.z : row.w;
}
bool tiltOn() {
  return tiltInfo.x != 1.0 || tiltInfo.y != 0.0 || tiltInfo.z != 1.0 || tiltInfo.w != 0.0;
}
bool tiltPassHidden(float height) {
  return tiltPass.x > 0.5 && height != tiltPass.y;
}
bool tiltEdgePassHidden(float sourceHeight, float targetHeight) {
  if (tiltPassHidden(max(sourceHeight, targetHeight))) return true;
  if (tiltPass.x < 1.5) return false;
  bool between = sourceHeight != targetHeight;
  return tiltPass.x < 2.5 ? !between : between;
}
`

const toScreenZ = `vec2 toScreenZ(vec2 world, float height) {
  if (globeInfo.z > 0.0 || !tiltOn()) return toScreen(world);
  vec2 delta = world - center - centerLow;
  float rx = delta.x * tiltInfo.x - delta.y * tiltInfo.y;
  float ry = delta.x * tiltInfo.y + delta.y * tiltInfo.x;
  return vec2(rx * zoom + viewport.x * 0.5, (ry * tiltInfo.z - height * tiltInfo.w) * zoom + viewport.y * 0.5);
}
`

const nodeHeight = `float nodeHeight(vec4 style) { return tiltHeight((uint(style.w + 0.5) >> 4u) & 255u); }
`

const edgeHeights = `  vec4 sourceStyle = texelFetch(nodeStyle, s, 0);
  vec4 targetStyle = texelFetch(nodeStyle, e, 0);
  float sourceHeight = nodeHeight(sourceStyle);
  float targetHeight = nodeHeight(targetStyle);
  if (tiltEdgePassHidden(sourceHeight, targetHeight)) {
    gl_Position = hidden;
    return;
  }
`

const nodePass = `  float nodeZ = nodeHeight(style);
  if (tiltPassHidden(nodeZ) || (tiltOn() && (flags & 3u) == 3u)) {
    gl_Position = hidden;
    return;
  }
`

function must(source: string, before: string, after: string): string {
  if (!source.includes(before)) {
    throw new Error('graph: tilt shader source does not match the flat renderer')
  }
  return source.replace(before, after)
}

export function tiltShader(source: string): string {
  const kind = kinds.get(source) ?? (source.includes(waypointAnchor) ? 'waypoint' : undefined)
  if (!kind) return source
  let out = source
  out = out.replace(
    '};\nlayout(std140) uniform States {',
    '  vec4 tiltInfo;\n  vec4 tiltHeights[32];\n};\nuniform vec2 tiltPass;\nlayout(std140) uniform States {',
  )
  out = out.replace('vec2 sphereScreen(', `${tiltFunctions}vec2 sphereScreen(`)
  out = out.replace('float sideOf(vec3 p)', `${toScreenZ}float sideOf(vec3 p)`)
  out = out.replace('bool boxStyle(', `${nodeHeight}bool boxStyle(`)
  out = out.replaceAll(
    'return toScreen(xy) + side *',
    'return toScreenZ(xy, nodeHeight(style)) + side *',
  )
  out = out.replace(
    'int edgeRouteOf(vec2 a, vec2 d, vec3 p, vec3 q, bool geodesic) {\n',
    'int edgeRouteOf(vec2 a, vec2 d, vec3 p, vec3 q, bool geodesic) {\n  if (tiltOn()) return 0;\n',
  )
  if (kind === 'edge' || kind === 'curve') {
    out = out.replace(
      'return bundleMix < 0.0 ? uvec4(0u) : texelFetch(edgePath, texel(edge), 0);',
      `uvec4 path = texelFetch(edgePath, texel(edge), 0);\n  return bundleMix < 0.0 || (tiltOn() && (path.x & ${fixedFlag}u) == 0u) || ${straightened} ? uvec4(0u) : path;`,
    )
  } else if (kind !== 'waypoint') {
    out = out.replace(
      'return bundleMix < 0.0 ? uvec4(0u) : texelFetch(edgePath, texel(edge), 0);',
      'return bundleMix < 0.0 || tiltOn() ? uvec4(0u) : texelFetch(edgePath, texel(edge), 0);',
    )
  }
  if (kind === 'node') {
    out = must(
      out,
      '  vec2 center = toScreen(xy);',
      `  float height = nodeHeight(style);
  if (tiltPassHidden(height)) {
    gl_Position = hidden;
    return;
  }
  vec2 center = toScreenZ(xy, height);`,
    )
  }
  if (kind === 'edge' || kind === 'curve') {
    out = must(
      out,
      '  vec2 d0 = texelFetch(nodePosition, e, 0).xy;\n  bool globe',
      `  vec2 d0 = texelFetch(nodePosition, e, 0).xy;
${edgeHeights}  bool globe`,
    )
  }
  if (kind === 'edge') {
    out = must(
      out,
      'vec2 ps = globe ? sphereScreen(pa, flatScreen(a0)) : flatScreen(a0);',
      'vec2 ps = globe ? sphereScreen(pa, flatScreen(a0)) : toScreenZ(a0, sourceHeight);',
    )
    out = must(
      out,
      'vec2 pt = globe ? sphereScreen(pd, flatScreen(d0)) : flatScreen(d0);',
      'vec2 pt = globe ? sphereScreen(pd, flatScreen(d0)) : toScreenZ(d0, targetHeight);',
    )
    out = must(
      out,
      'float start = outlineReach(nodeOutline(s, texelFetch(nodeStyle, s, 0), scaleAt(a0)), dir);',
      'float start = outlineReach(nodeOutline(s, sourceStyle, scaleAt(a0)), dir);',
    )
    out = must(
      out,
      'float end = len - outlineReach(nodeOutline(e, texelFetch(nodeStyle, e, 0), scaleAt(d0)), -dir);',
      'float end = len - outlineReach(nodeOutline(e, targetStyle, scaleAt(d0)), -dir);',
    )
  }
  if (kind === 'curve') {
    out = must(
      out,
      'vec2 a = globe ? sphereScreen(pa, flatScreen(a0)) : flatScreen(a0);',
      'vec2 a = globe ? sphereScreen(pa, flatScreen(a0)) : toScreenZ(a0, sourceHeight);',
    )
    out = must(
      out,
      'vec2 d = globe ? sphereScreen(pd, flatScreen(d0)) : flatScreen(d0);',
      'vec2 d = globe ? sphereScreen(pd, flatScreen(d0)) : toScreenZ(d0, targetHeight);',
    )
    out = must(
      out,
      'vec4 sourceOutline = nodeOutline(s, texelFetch(nodeStyle, s, 0), scaleAt(a0));',
      'vec4 sourceOutline = nodeOutline(s, sourceStyle, scaleAt(a0));',
    )
    out = must(
      out,
      'vec4 targetOutline = nodeOutline(e, texelFetch(nodeStyle, e, 0), scaleAt(d0));',
      'vec4 targetOutline = nodeOutline(e, targetStyle, scaleAt(d0));',
    )
  }
  if (kind === 'waypoint') {
    out = must(out, 'if (!fixedPath(path) ||', `if (!fixedPath(path) || ${straightened} ||`)
    out = must(
      out,
      '  vec2 d = texelFetch(nodePosition, e, 0).xy;\n  vec2 wraps',
      `  vec2 d = texelFetch(nodePosition, e, 0).xy;\n${edgeHeights}  vec2 wraps`,
    )
    out = must(
      out,
      waypointAnchor,
      `  float edgeH = max(sourceHeight, targetHeight);
  vec2 here = toScreenZ(world, k <= 0 ? sourceHeight : k >= count - 1 ? targetHeight : edgeH);`,
    )
    out = must(
      out,
      'vec2 back = k > 0 ? toScreen(fixedPoint(path, k - 1, a, d, wraps) + copy) : here;',
      'vec2 back = k > 0 ? toScreenZ(fixedPoint(path, k - 1, a, d, wraps) + copy, k <= 1 ? sourceHeight : k - 1 >= count - 1 ? targetHeight : edgeH) : here;',
    )
    out = must(
      out,
      'vec2 ahead = k < count - 1 ? toScreen(fixedPoint(path, k + 1, a, d, wraps) + copy) : here;',
      'vec2 ahead = k < count - 1 ? toScreenZ(fixedPoint(path, k + 1, a, d, wraps) + copy, k + 1 >= count - 1 ? targetHeight : edgeH) : here;',
    )
    out = must(
      out,
      'vec2 start0 = toScreen(a + copy);',
      'vec2 start0 = toScreenZ(a + copy, sourceHeight);',
    )
    out = must(
      out,
      'vec2 firstScreen = toScreen(first);',
      'vec2 firstScreen = toScreenZ(first, edgeH);',
    )
    out = must(
      out,
      'vec2 lastScreen = toScreen(last);',
      'vec2 lastScreen = toScreenZ(last, edgeH);',
    )
    out = must(
      out,
      'vec2 tipScreen = toScreen(tip);',
      'vec2 tipScreen = toScreenZ(tip, targetHeight);',
    )
    out = must(
      out,
      'vec4 sourceOutline = nodeOutline(s, texelFetch(nodeStyle, s, 0), scaleAt(a));',
      'vec4 sourceOutline = nodeOutline(s, sourceStyle, scaleAt(a));',
    )
    out = must(
      out,
      'vec4 targetOutline = nodeOutline(e, texelFetch(nodeStyle, e, 0), scaleAt(d));',
      'vec4 targetOutline = nodeOutline(e, targetStyle, scaleAt(d));',
    )
  }
  if (kind === 'label') {
    out = must(
      out,
      `  if (kind != 2u && (glyphKind & ${hullGlyph}u) != 0u) {`,
      `  if (kind != 2u && (glyphKind & ${planeGlyph}u) != 0u) {
    float planePixels = glyphSize * min(1.0, glyphFit.x * scaleAt(glyphAnchor.xy) + glyphFit.y);
    vOpacity = 1.0;
    gl_Position = glyphAnchor.w < 0.5 || planePixels < labelMin || worldSide(glyphAnchor.xy) < 0.0 ? hidden
      : toClip(toScreenZ(glyphAnchor.xy, glyphAnchor.z) + layoutGlyph(kind, planePixels, 0.0, none, 0u));
    return;
  }
  if (kind != 2u && (glyphKind & ${hullGlyph}u) != 0u) {`,
    )
    if (out.includes('  vec2 a = toScreen(a0);')) {
      out = must(
        out,
        '  vec2 d0 = texelFetch(nodePosition, e, 0).xy;\n  vec2 a = toScreen(a0);',
        `  vec2 d0 = texelFetch(nodePosition, e, 0).xy;
${edgeHeights}  vec2 a = toScreenZ(a0, sourceHeight);`,
      )
      out = must(
        out,
        'vec4 sourceOutline = nodeOutline(s, texelFetch(nodeStyle, s, 0), scaleAt(a0));',
        'vec4 sourceOutline = nodeOutline(s, sourceStyle, scaleAt(a0));',
      )
      out = must(
        out,
        'vec4 targetOutline = nodeOutline(e, texelFetch(nodeStyle, e, 0), scaleAt(d0));',
        'vec4 targetOutline = nodeOutline(e, targetStyle, scaleAt(d0));',
      )
      out = must(
        out,
        'vec2 chord = toScreen(d0) - a;',
        'vec2 chord = toScreenZ(d0, targetHeight) - a;',
      )
      out = must(out, 'loop ? origin : toScreen(d0)', 'loop ? origin : toScreenZ(d0, targetHeight)')
      out = must(out, 'vec2 d = toScreen(d0);', 'vec2 d = toScreenZ(d0, targetHeight);')
    }
    out = must(
      out,
      'uint flags = uint(style.w + 0.5);\n  uint mask',
      `uint flags = uint(style.w + 0.5);
${nodePass}  uint mask`,
    )
    out = must(
      out,
      'vec2 anchor = toScreen(xy) + dir * reach;',
      'vec2 anchor = toScreenZ(xy, nodeHeight(style)) + dir * reach;',
    )
  }
  if (kind === 'badge') {
    out = must(
      out,
      'uint flags = uint(style.w + 0.5);\n  uint mask',
      `uint flags = uint(style.w + 0.5);
${nodePass}  uint mask`,
    )
  }
  return out
}

export const tiltHeader: string = tiltShader(header)
