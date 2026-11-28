import { Color, CubicBezierCurve3, CurvePath, LineCurve3, Vector3 } from 'three'
import type { MeshPhysicalMaterial } from 'three'

export type PipePoint = [number, number, number]

/** Straight pipe spools and quarter-circle elbows; no Catmull-Rom overshoot. */
export function roundedPipePath(points: PipePoint[], bend = 0.3) {
  const path = new CurvePath<Vector3>()
  const vertices = points.map((point) => new Vector3(...point))
  let cursor = vertices[0]
  for (let i = 1; i < vertices.length - 1; i++) {
    const corner = vertices[i]
    const incoming = corner.clone().sub(vertices[i - 1])
    const outgoing = vertices[i + 1].clone().sub(corner)
    const trim = Math.min(bend, incoming.length() * 0.45, outgoing.length() * 0.45)
    incoming.normalize()
    outgoing.normalize()
    if (incoming.dot(outgoing) > 0.999) continue
    const entry = corner.clone().addScaledVector(incoming, -trim)
    const exit = corner.clone().addScaledVector(outgoing, trim)
    path.add(new LineCurve3(cursor, entry))
    // Cubic approximation of a circular 90-degree elbow, tangent at both ends.
    path.add(
      new CubicBezierCurve3(
        entry,
        entry.clone().addScaledVector(incoming, trim * 0.55228475),
        exit.clone().addScaledVector(outgoing, -trim * 0.55228475),
        exit,
      ),
    )
    cursor = exit
  }
  path.add(new LineCurve3(cursor, vertices[vertices.length - 1]))
  return path
}

export interface PipeFlow {
  update(elapsed: number): void
  setTheme(dark: boolean): void
}

/** Illustrative flow direction only; never a measured velocity or temperature. */
export function attachPipeFlow(material: MeshPhysicalMaterial, tint: string): PipeFlow {
  const time = { value: 0 }
  const strength = { value: 0.72 }
  const color = { value: new Color(tint) }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPipeTime = time
    shader.uniforms.uPipeStrength = strength
    shader.uniforms.uPipeColor = color
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vPipeDistance;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvPipeDistance = uv.x;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vPipeDistance;
        uniform float uPipeTime;
        uniform float uPipeStrength;
        uniform vec3 uPipeColor;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float trail = mod(uPipeTime * 0.85 - vPipeDistance + 3800.0, 3.8);
        float pulse = smoothstep(0.0, 0.055, trail) * (1.0 - smoothstep(0.09, 0.85, trail));
        diffuseColor.rgb = mix(diffuseColor.rgb, uPipeColor, pulse * 0.24);
        totalEmissiveRadiance += uPipeColor * pulse * uPipeStrength;`,
      )
  }
  material.customProgramCacheKey = () => 'hydronic-surface-flow-v1'
  return {
    update: (elapsed) => {
      time.value = elapsed
    },
    setTheme: (dark) => {
      strength.value = dark ? 0.46 : 0.72
    },
  }
}
