import {
  Color,
  CubicBezierCurve3,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  ShaderMaterial,
  TubeGeometry,
  Vector3,
} from 'three'
import type { BufferGeometry, Material, Object3D } from 'three'

export interface CollectionSignal {
  update(elapsed: number): void
  setTheme(dark: boolean): void
}

/** A local illustration of packets, not measured traffic or a physical cable. */
export function buildCollectionSignal(options: {
  index: number
  start: Vector3
  destination: Vector3
  parent: Object3D
  ownGeometry<T extends BufferGeometry>(geometry: T): T
  ownMaterial<T extends Material>(material: T): T
}): CollectionSignal {
  const { index, start, destination, parent, ownGeometry, ownMaterial } = options
  const path = new CubicBezierCurve3(
    start,
    new Vector3(start.x, 2.3, start.z + 1),
    new Vector3(4.6, 2.9, -0.5),
    destination,
  )
  const length = path.getLength()
  const duration = 7 + index * 1.5
  const phase = 0.16 + index * 0.38
  const uniforms = {
    uLength: { value: length },
    uHead: { value: 0 },
    uLineColor: { value: new Color('#78958d') },
    uPacketColor: { value: new Color('#429e8c') },
    uBaseAlpha: { value: 0.24 },
  }
  const surface = ownMaterial(
    new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
      vertexShader: `
      varying float vDistance;
      uniform float uLength;
      void main() {
        vDistance = uv.x * uLength;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
      fragmentShader: `
      varying float vDistance;
      uniform float uLength;
      uniform float uHead;
      uniform float uBaseAlpha;
      uniform vec3 uLineColor;
      uniform vec3 uPacketColor;
      void main() {
        float dash = 1.0 - smoothstep(0.10, 0.14, mod(vDistance, 0.36));
        float tail = uHead - vDistance;
        float packet = step(0.0, tail) * (1.0 - smoothstep(0.60, 0.95, tail));
        packet *= 1.0 - smoothstep(0.12, 0.17, mod(tail + 28.0, 0.28));
        float ends = smoothstep(0.0, 0.06, vDistance) * (1.0 - smoothstep(uLength - 0.06, uLength, vDistance));
        float alpha = max(uBaseAlpha * dash, packet * 0.92) * ends;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(mix(uLineColor, uPacketColor, packet), alpha);
        #include <colorspace_fragment>
      }`,
    }),
  )
  const shape = ownGeometry(new TubeGeometry(path, 72, 0.026, 5))
  const link = new Mesh(shape, surface)
  link.name = `meter-signal-path-${index}`
  link.castShadow = link.receiveShadow = false
  parent.add(link)

  const ringShape = ownGeometry(new RingGeometry(0.82, 1, 40))
  const ringSurface = ownMaterial(
    new MeshBasicMaterial({
      color: '#6cae98',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
    }),
  )
  const receipt = new Mesh(ringShape, ringSurface)
  receipt.name = `gateway-receipt-${index}`
  receipt.position.copy(destination)
  receipt.position.y += 0.015 + index * 0.012
  receipt.rotation.x = -Math.PI / 2
  receipt.castShadow = receipt.receiveShadow = false
  parent.add(receipt)

  return {
    update(elapsed) {
      const progress = (((elapsed / duration + phase) % 1) + 1) % 1
      // A short off-path interval lets the complete tail leave the receiver
      // before the next burst emerges at the meter, with no endpoint teleport.
      uniforms.uHead.value = progress * (length + 1) - 0.1
      const arrivalPhase = (length + 0.1) / (length + 1)
      const sinceArrival = ((progress - arrivalPhase + 1) % 1) * duration
      const pulse = Math.min(sinceArrival / 0.95, 1)
      ringSurface.opacity = sinceArrival < 0.95 ? Math.sin(pulse * Math.PI) ** 2 * 0.17 : 0
      receipt.visible = ringSurface.opacity > 0.001
      receipt.scale.setScalar(0.09 + pulse * 0.25)
    },
    setTheme(dark) {
      uniforms.uLineColor.value.set(dark ? '#a1c5b6' : '#78958d')
      uniforms.uPacketColor.value.set(dark ? '#d7f6e7' : '#429e8c')
      uniforms.uBaseAlpha.value = dark ? 0.16 : 0.24
      ringSurface.color.set(dark ? '#d3f0da' : '#6cae98')
    },
  }
}
