import { describe, expect, it } from 'vitest'
import { MeshPhysicalMaterial, Vector3 } from 'three'
import { attachPipeFlow, roundedPipePath } from './diorama-hydronics'

describe('engineered miniature pipework', () => {
  it('keeps straight runs straight and rounds elbows without spline overshoot', () => {
    const path = roundedPipePath([
      [0, 0, 0],
      [4, 0, 0],
      [4, 0, 3],
      [4, 2, 3],
    ])
    expect(path.getPointAt(0).toArray()).toEqual([0, 0, 0])
    expect(path.getPointAt(1).toArray()).toEqual([4, 2, 3])
    expect(path.getTangentAt(0).distanceTo(new Vector3(1, 0, 0))).toBeLessThan(0.001)
    expect(path.getTangentAt(1).distanceTo(new Vector3(0, 1, 0))).toBeLessThan(0.001)
    for (let i = 0; i <= 500; i++) {
      const p = path.getPointAt(i / 500)
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.x).toBeLessThanOrEqual(4 + 1e-10)
      expect(p.y).toBeGreaterThanOrEqual(0)
      expect(p.y).toBeLessThanOrEqual(2 + 1e-10)
      expect(p.z).toBeGreaterThanOrEqual(0)
      expect(p.z).toBeLessThanOrEqual(3 + 1e-10)
      if (p.x < 3.65) expect(p.z).toBe(0)
    }
  })

  it('drives restrained surface flow from the shared elapsed clock, including pause and rewind', () => {
    const material = new MeshPhysicalMaterial()
    const flow = attachPipeFlow(material, '#f1bb88')
    const shader = {
      uniforms: {},
      vertexShader: '#include <common>\n#include <uv_vertex>',
      fragmentShader: '#include <common>\n#include <emissivemap_fragment>',
    }
    material.onBeforeCompile(shader as never, null as never)
    const uniforms = shader.uniforms as Record<string, { value: unknown }>
    flow.update(12)
    expect(uniforms.uPipeTime.value).toBe(12)
    flow.update(12)
    expect(uniforms.uPipeTime.value).toBe(12)
    flow.update(1)
    expect(uniforms.uPipeTime.value).toBe(1)
    const day = uniforms.uPipeStrength.value
    flow.setTheme(true)
    expect(uniforms.uPipeStrength.value).not.toBe(day)
    flow.setTheme(false)
    expect(uniforms.uPipeStrength.value).toBe(day)
    expect(shader.vertexShader).toContain('vPipeDistance = uv.x')
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance +=')
    material.dispose()
  })
})
