import type { TiltDrawContext, TiltFramePlane, TiltLayer } from '../core/tilt-engine'
import { createProgram, createVertexArray } from '../webgl/gl'
import { tiltPasses } from './layout'
import { planeFragment, planeVertex } from './plane-shaders'

interface PlanePass {
  readonly program: WebGLProgram
  readonly vao: WebGLVertexArrayObject
  readonly bounds: WebGLUniformLocation | null
  readonly height: WebGLUniformLocation | null
  readonly fill: WebGLUniformLocation | null
  readonly stroke: WebGLUniformLocation | null
}

export function createTiltLayer(
  gl: WebGL2RenderingContext,
  blocks: Readonly<Record<string, number>>,
): TiltLayer {
  let planePass: PlanePass | null = null

  function planeProgram(): PlanePass {
    if (planePass) return planePass
    const program = createProgram(gl, planeVertex, planeFragment, blocks)
    planePass = {
      program,
      vao: createVertexArray(gl, program, []),
      bounds: gl.getUniformLocation(program, 'planeBounds'),
      height: gl.getUniformLocation(program, 'planeHeight'),
      fill: gl.getUniformLocation(program, 'planeFill'),
      stroke: gl.getUniformLocation(program, 'planeStroke'),
    }
    return planePass
  }

  function drawPlane(context: TiltDrawContext, plane: TiltFramePlane): void {
    const bounds = context.layout.planeBounds?.get(plane.height) ?? context.layout.bounds
    if (!bounds || (context.view.pitch ?? 0) === 0) return
    const pass = planeProgram()
    gl.useProgram(pass.program)
    gl.uniform4f(
      pass.bounds,
      bounds.minX - context.originX,
      bounds.minY - context.originY,
      bounds.maxX - context.originX,
      bounds.maxY - context.originY,
    )
    gl.uniform1f(pass.height, plane.height)
    gl.uniform4f(
      pass.fill,
      (plane.fill[0] ?? 0) / 255,
      (plane.fill[1] ?? 0) / 255,
      (plane.fill[2] ?? 0) / 255,
      (plane.fill[3] ?? 0) / 255,
    )
    gl.uniform4f(
      pass.stroke,
      (plane.stroke[0] ?? 0) / 255,
      (plane.stroke[1] ?? 0) / 255,
      (plane.stroke[2] ?? 0) / 255,
      (plane.stroke[3] ?? 0) / 255,
    )
    gl.bindVertexArray(pass.vao)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.bindVertexArray(null)
  }

  return {
    draw(context) {
      const marks = context.marks
      if ((context.view.pitch ?? 0) === 0) {
        for (const mark of marks) context.drawMark(mark)
        context.drawLabels()
      } else {
        const { heights } = tiltPasses(context.layout)
        const planes = new Map((context.planes ?? []).map((plane) => [plane.height, plane]))
        for (const height of heights) {
          context.pass(height, 2)
          for (const mark of marks) if (mark.kind === 'edges') context.drawMark(mark)
          const plane = planes.get(height)
          if (plane) drawPlane(context, plane)
          context.pass(height, 3)
          for (const mark of marks) if (mark.kind === 'edges') context.drawMark(mark)
          context.pass(height, 1)
          for (const mark of marks) if (mark.kind === 'nodes') context.drawMark(mark)
          context.drawLabels()
        }
      }
      context.pass(null, 1)
      context.drawPlaneLabels()
      context.drawOverlays()
    },

    destroy() {
      if (!planePass) return
      gl.deleteVertexArray(planePass.vao)
      gl.deleteProgram(planePass.program)
      planePass = null
    },
  }
}
