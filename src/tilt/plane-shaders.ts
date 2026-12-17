import { tiltHeader } from './shaders'

export const planeVertex: string = `${tiltHeader}
uniform vec4 planeBounds;
uniform float planeHeight;
out vec2 vPlane;
void main() {
  vec2 local = vec2(gl_VertexID == 1 || gl_VertexID == 3 ? 1.0 : 0.0, gl_VertexID >= 2 ? 1.0 : 0.0);
  vec2 origin = toScreenZ(planeBounds.xy, planeHeight);
  vec2 basisU = toScreenZ(vec2(planeBounds.z, planeBounds.y), planeHeight) - origin;
  vec2 basisV = toScreenZ(vec2(planeBounds.x, planeBounds.w), planeHeight) - origin;
  float determinant = basisU.x * basisV.y - basisU.y * basisV.x;
  vPlane = local;
  if (abs(determinant) < 0.000001) {
    gl_Position = hidden;
    return;
  }
  vec2 normalU = vec2(-basisV.y, basisV.x) / length(basisV);
  if (dot(normalU, basisU) > 0.0) normalU = -normalU;
  vec2 normalV = vec2(-basisU.y, basisU.x) / length(basisU);
  if (dot(normalV, basisV) > 0.0) normalV = -normalV;
  if (1.0 - abs(dot(normalU, normalV)) < 0.000001) {
    gl_Position = hidden;
    return;
  }
  vec2 outwardU = local.x < 0.5 ? normalU : -normalU;
  vec2 outwardV = local.y < 0.5 ? normalV : -normalV;
  float miter = 1.0 + dot(outwardU, outwardV);
  vec2 offset = 2.0 * (outwardU + outwardV) / miter;
  vec2 world = mix(planeBounds.xy, planeBounds.zw, local);
  vec2 screen = toScreenZ(world, planeHeight);
  vec2 delta = vec2(
    offset.x * basisV.y - offset.y * basisV.x,
    basisU.x * offset.y - basisU.y * offset.x
  ) / determinant;
  vPlane = local + delta;
  gl_Position = toClip(screen + offset);
}
`

export const planeFragment: string = `${tiltHeader}
uniform vec4 planeFill;
uniform vec4 planeStroke;
in vec2 vPlane;
out vec4 fragColor;
void main() {
  float edge = min(min(vPlane.x, 1.0 - vPlane.x), min(vPlane.y, 1.0 - vPlane.y));
  float aa = max(fwidth(edge), 0.00001);
  float pixelDistance = edge / aa;
  float fillCover = clamp(pixelDistance + 0.5, 0.0, 1.0);
  float strokeRadius = 0.75 * pixelRatio;
  float strokeCover = 1.0 - smoothstep(max(0.0, strokeRadius - 0.5), strokeRadius + 0.5, abs(pixelDistance));
  float strokeAlpha = planeStroke.a * strokeCover;
  float fillAlpha = planeFill.a * fillCover * (1.0 - strokeAlpha);
  fragColor = vec4(
    planeStroke.rgb * strokeAlpha + planeFill.rgb * fillAlpha,
    strokeAlpha + fillAlpha
  );
}
`
