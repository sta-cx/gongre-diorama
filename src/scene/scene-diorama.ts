import {
  BoxGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CylinderGeometry,
  DataTexture,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  Object3D,
  PointLight,
  RepeatWrapping,
  RGBAFormat,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three'
import type { BufferGeometry, Curve, Material, Texture } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { buildDioramaLandscape } from './diorama-landscape'
import { attachPipeFlow, roundedPipePath } from './diorama-hydronics'
import type { PipeFlow } from './diorama-hydronics'
import { buildCollectionSignal } from './diorama-signals'
import type { CollectionSignal } from './diorama-signals'

export interface HeatingDiorama {
  root: Group
  update(elapsed: number): void
  setTheme(dark: boolean): void
  dispose(): void
}

type Point = [number, number, number]
type Surface = MeshPhysicalMaterial | MeshBasicMaterial
interface Motion {
  object: Object3D
  points: Float32Array
  tangents?: Float32Array
  duration: number
  phase: number
  reverse?: boolean
  orient?: boolean
  headingOffset: number
  heightOffset: number
}

/** Physical miniature only: the caller owns the clock, camera and renderer. */
export function createHeatingDiorama(): HeatingDiorama {
  const root = new Group()
  root.name = 'heating-community'
  const geometries = new Set<BufferGeometry>()
  const materials = new Set<Material>()
  const textures = new Set<Texture>()
  const instances = new Set<InstancedMesh>()
  const lights: PointLight[] = []
  const geometryCache = new Map<string, BufferGeometry>()
  const batches = new Map<
    string,
    { parent: Object3D; shape: BufferGeometry; material: Surface; transforms: number[][] }
  >()
  const palette: { material: Surface; day: string; night: string; glow: number }[] = []
  const motions: Motion[] = []
  const pipeFlows: PipeFlow[] = []
  const collectionSignals: CollectionSignal[] = []
  const pipework = new Map<string, Mesh<TubeGeometry>>()
  const rotors: Object3D[] = []
  const needles: Object3D[] = []
  const pedestrians: { root: Group; limbs: Object3D[]; phase: number }[] = []
  const puffs: { object: Mesh; material: MeshBasicMaterial; phase: number }[] = []
  const wheels: Object3D[] = []
  const wings: Object3D[] = []
  const dummy = new Object3D()
  const up = new Vector3(0, 1, 0)
  const direction = new Vector3()
  let disposed = false
  let piston: Object3D | undefined
  let cube: BoxGeometry
  let cylinder: CylinderGeometry
  let sphere: SphereGeometry
  let torus: TorusGeometry

  function ownGeometry<T extends BufferGeometry>(shape: T): T {
    geometries.add(shape)
    return shape
  }
  function ownTexture<T extends Texture>(texture: T): T {
    textures.add(texture)
    return texture
  }
  function material(day: string, roughness = 0.65, metalness = 0, night = day, glow = 0) {
    const value = new MeshPhysicalMaterial({
      color: day,
      roughness,
      metalness,
      clearcoat: metalness ? 0.18 : 0.03,
      clearcoatRoughness: 0.45,
      emissive: glow ? day : '#000000',
      emissiveIntensity: glow ? 0.18 : 0,
    })
    materials.add(value)
    palette.push({ material: value, day, night, glow })
    return value
  }
  function ownMaterial<T extends Material>(value: T): T {
    materials.add(value)
    return value
  }
  function group(name: string, parent: Object3D = root, x = 0, y = 0, z = 0) {
    const value = new Group()
    value.name = name
    value.position.set(x, y, z)
    parent.add(value)
    return value
  }
  function mesh<T extends BufferGeometry>(
    parent: Object3D,
    shape: T,
    surface: Surface,
    at: Point,
    scale: Point = [1, 1, 1],
  ) {
    const value = new Mesh(shape, surface)
    value.position.set(...at)
    value.scale.set(...scale)
    value.castShadow = true
    value.receiveShadow = true
    parent.add(value)
    return value
  }
  function rounded(w: number, h: number, d: number, radius = 0.06) {
    const r = Math.min(radius, w / 3, h / 3, d / 3)
    const key = `${w}/${h}/${d}/${r}`
    let shape = geometryCache.get(key)
    if (!shape) {
      shape = ownGeometry(new RoundedBoxGeometry(w, h, d, 2, r))
      geometryCache.set(key, shape)
    }
    return shape
  }
  function box(
    parent: Object3D,
    surface: Surface,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0.06,
  ) {
    return mesh(parent, rounded(w, h, d, r), surface, [x, y, z])
  }
  // Repeated small architecture is combined by parent, geometry and material.
  function detail(
    parent: Object3D,
    shape: BufferGeometry,
    surface: Surface,
    at: Point,
    scale: Point,
    rotation: Point = [0, 0, 0],
  ) {
    const key = `${parent.id}/${shape.id}/${surface.uuid}`
    let batch = batches.get(key)
    if (!batch) {
      batch = { parent, shape, material: surface, transforms: [] }
      batches.set(key, batch)
    }
    dummy.position.set(...at)
    dummy.scale.set(...scale)
    dummy.rotation.set(...rotation)
    dummy.updateMatrix()
    batch.transforms.push(dummy.matrix.elements.slice())
  }
  function bar(parent: Object3D, surface: Surface, at: Point, scale: Point, rotation?: Point) {
    detail(parent, cube, surface, at, scale, rotation)
  }
  function drum(
    parent: Object3D,
    surface: Surface,
    x: number,
    y: number,
    z: number,
    radius: number,
    height: number,
    rotation: Point = [0, 0, 0],
  ) {
    const value = mesh(parent, cylinder, surface, [x, y, z], [radius, height, radius])
    value.rotation.set(...rotation)
    return value
  }
  function rod(parent: Object3D, surface: Surface, from: Point, to: Point, radius = 0.04) {
    direction.set(to[0] - from[0], to[1] - from[1], to[2] - from[2])
    const value = drum(
      parent,
      surface,
      (from[0] + to[0]) / 2,
      (from[1] + to[1]) / 2,
      (from[2] + to[2]) / 2,
      radius,
      direction.length(),
    )
    value.quaternion.setFromUnitVectors(up, direction.normalize())
    return value
  }
  function hoop(
    parent: Object3D,
    surface: Surface,
    at: Point,
    radius: number,
    rotation: Point = [0, 0, 0],
  ) {
    const value = mesh(parent, torus, surface, at, [radius, radius, radius])
    value.rotation.set(...rotation)
    return value
  }
  function curve(points: Point[], closed = false) {
    return new CatmullRomCurve3(
      points.map((point) => new Vector3(...point)),
      closed,
      'centripetal',
      0.1,
    )
  }
  function pipe(name: string, parent: Object3D, surface: Surface, points: Point[], radius = 0.16) {
    const path = roundedPipePath(points)
    const length = path.getLength()
    const shape = ownGeometry(
      new TubeGeometry(path, Math.max(24, Math.ceil(length * 9)), radius, 10),
    )
    // Distance-based UVs give every spool the same calm visual speed, regardless
    // of length. Flow is shaded on the insulation, with no floating particles.
    const uv = shape.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * length)
    const value = mesh(parent, shape, surface, [0, 0, 0])
    value.name = name
    pipework.set(name, value)
    return value
  }
  function alignPipeFlow(referenceName: string, targetName: string, endpoint: 0 | 1) {
    const reference = pipework.get(referenceName)!
    const target = pipework.get(targetName)!
    const targetPath = target.geometry.parameters.path
    const point = reference.worldToLocal(target.localToWorld(targetPath.getPointAt(endpoint)))
    const path = reference.geometry.parameters.path
    // Find arc distance at the actual tee/union, once during construction.
    // A bounded local search also works across elbows without per-frame work.
    const sample = new Vector3()
    let best = 0
    let nearest = Infinity
    function distance(t: number) {
      return path.getPointAt(t, sample).distanceToSquared(point)
    }
    for (let i = 0; i <= 256; i++) {
      const d = distance(i / 256)
      if (d < nearest) {
        nearest = d
        best = i / 256
      }
    }
    let low = Math.max(0, best - 1 / 256)
    let high = Math.min(1, best + 1 / 256)
    for (let i = 0; i < 24; i++) {
      const a = low + (high - low) / 3
      const b = high - (high - low) / 3
      if (distance(a) < distance(b)) high = b
      else low = a
    }
    const offset =
      reference.geometry.getAttribute('uv').getX(0) +
      ((low + high) / 2) * path.getLength() -
      endpoint * targetPath.getLength()
    const uv = target.geometry.getAttribute('uv')
    const delta = offset - uv.getX(0)
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) + delta)
  }
  function samples(path: Curve<Vector3>, orient: boolean) {
    const points = new Float32Array(257 * 3)
    const tangents = orient ? new Float32Array(257 * 2) : undefined
    const sample = new Vector3()
    path.updateArcLengths()
    for (let i = 0; i <= 256; i++) {
      path.getPointAt(i / 256, sample)
      sample.toArray(points, i * 3)
      if (tangents) {
        path.getTangentAt(i / 256, sample)
        tangents[i * 2] = sample.x
        tangents[i * 2 + 1] = sample.z
      }
    }
    return { points, tangents }
  }
  function travel(
    object: Object3D,
    path: Curve<Vector3>,
    duration: number,
    phase = 0,
    orient = false,
    reverse = false,
    headingOffset = 0,
    heightOffset = 0,
  ) {
    motions.push({
      object,
      ...samples(path, orient),
      duration,
      phase,
      orient,
      reverse,
      headingOffset,
      heightOffset,
    })
  }
  function noiseTexture(dark: boolean) {
    const size = 128
    const pixels = new Uint8Array(size * size * 4)
    let seed = 7419
    for (let i = 0; i < size * size; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const value = (dark ? 115 : 205) + ((seed >>> 24) % 28) - 14
      pixels[i * 4] = value
      pixels[i * 4 + 1] = value - (dark ? 0 : 4)
      pixels[i * 4 + 2] = value - (dark ? 1 : 12)
      pixels[i * 4 + 3] = 255
    }
    const texture = ownTexture(new DataTexture(pixels, size, size, RGBAFormat))
    texture.wrapS = texture.wrapT = RepeatWrapping
    texture.repeat.set(6, 6)
    texture.colorSpace = SRGBColorSpace
    texture.needsUpdate = true
    return texture
  }
  function graphic(kind: 'station' | 'service' | 'gauge' | 'van') {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = kind === 'gauge' ? 512 : 128
    const ctx = canvas.getContext('2d')
    if (!ctx) return noiseTexture(false)
    ctx.fillStyle = kind === 'gauge' ? '#e9e5d7' : '#254f50'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    if (kind === 'gauge') {
      ctx.strokeStyle = '#334343'
      ctx.lineWidth = 5
      for (let i = 0; i <= 24; i++) {
        const a = Math.PI * (0.75 + i / 16)
        const r = i % 4 ? 180 : 163
        ctx.beginPath()
        ctx.moveTo(256 + Math.cos(a) * r, 256 + Math.sin(a) * r)
        ctx.lineTo(256 + Math.cos(a) * 204, 256 + Math.sin(a) * 204)
        ctx.stroke()
      }
      ctx.fillStyle = '#44504d'
      ctx.font = '32px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('MPa', 256, 355)
      ctx.font = '23px sans-serif'
      ctx.fillText('0', 120, 382)
      ctx.fillText('1.6', 389, 382)
    } else {
      ctx.fillStyle = '#e7d5a8'
      ctx.fillRect(16, 16, 6, 96)
      ctx.font = '600 38px sans-serif'
      ctx.fillText(
        kind === 'station'
          ? 'HEAT EXCHANGE / 01'
          : kind === 'service'
            ? 'SERVICE • AUTHORIZED'
            : 'THERMAL SERVICE',
        42,
        58,
      )
      ctx.font = '18px sans-serif'
      ctx.fillStyle = '#b4c5b9'
      ctx.fillText(
        kind === 'station' ? 'COMMUNITY ENERGY STATION' : 'LOCAL MAINTENANCE TEAM',
        44,
        94,
      )
    }
    const texture = ownTexture(new CanvasTexture(canvas))
    texture.colorSpace = SRGBColorSpace
    texture.anisotropy = 4
    return texture
  }

  function dispose() {
    if (disposed) return
    disposed = true
    instances.forEach((value) => value.dispose())
    lights.forEach((light) => light.shadow.dispose())
    geometries.forEach((value) => value.dispose())
    materials.forEach((value) => value.dispose())
    textures.forEach((value) => value.dispose())
    root.clear()
    root.removeFromParent()
    batches.clear()
    geometryCache.clear()
    pipework.clear()
    pipeFlows.length = 0
    collectionSignals.length = 0
    motions.length = 0
    rotors.length = 0
    needles.length = 0
    pedestrians.length = 0
    puffs.length = 0
    wheels.length = 0
    wings.length = 0
    piston = undefined
    geometries.clear()
    materials.clear()
    textures.clear()
    instances.clear()
    lights.length = 0
    palette.length = 0
  }

  try {
    cube = ownGeometry(new BoxGeometry(1, 1, 1))
    cylinder = ownGeometry(new CylinderGeometry(1, 1, 1, 20))
    sphere = ownGeometry(new SphereGeometry(1, 12, 8))
    torus = ownGeometry(new TorusGeometry(1, 0.065, 6, 24))
    const ivory = material('#e5dfca', 0.49, 0.08, '#bdc5bd')
    const cement = material('#c8c1ad', 0.95, 0, '#7c8b8a')
    cement.map = noiseTexture(false)
    const asphalt = material('#696e69', 0.98, 0, '#47525b')
    asphalt.map = noiseTexture(true)
    const teal = material('#427b77', 0.42, 0.32, '#477d80')
    const steel = material('#a5b2ac', 0.32, 0.8)
    const graphite = material('#364749', 0.56, 0.5)
    const red = material('#b85e47', 0.48, 0.17, '#c37b60')
    const blue = material('#43818e', 0.44, 0.25, '#61a0b0')
    const brass = material('#b49a63', 0.32, 0.7)
    const ochre = material('#cba55e', 0.75)
    const white = material('#ded9c7', 0.7)
    const glass = material('#355b63', 0.2, 0.38, '#294a5a')
    glass.clearcoat = 0.7
    const window = material('#b9c9bd', 0.27, 0.2, '#efc58b', 0.85)
    const wall = material('#d9cbb1', 0.84, 0, '#aaa99b')
    const brick = material('#b48b72', 0.9, 0, '#8c8c83')
    const bark = material('#766e53', 0.94)
    const leaf = material('#547965', 0.97, 0, '#496c5f')
    const leafLight = material('#82936b', 0.94, 0, '#667e69')
    const soil = material('#676557', 1)
    const tire = material('#303b3a', 0.92)
    const lamp = material('#ffe2a6', 0.28, 0, '#ffe1a3', 3.2)
    const supplyPipe = material('#b85e47', 0.48, 0.17, '#c37b60')
    const returnPipe = material('#43818e', 0.44, 0.25, '#61a0b0')
    supplyPipe.name = 'supply-surface-flow'
    returnPipe.name = 'return-surface-flow'
    pipeFlows.push(attachPipeFlow(supplyPipe, '#f1bb88'), attachPipeFlow(returnPipe, '#9dd6d5'))
    const gaugeFace = material('#f0ebdf', 0.65)
    gaugeFace.map = graphic('gauge')
    const sign = material('#ffffff', 0.75)
    sign.map = graphic('station')
    const serviceSign = material('#ffffff', 0.75)
    serviceSign.map = graphic('service')
    const vanSign = material('#ffffff', 0.75)
    vanSign.map = graphic('van')

    function label(parent: Object3D, surface: Surface, at: Point, w: number, h: number) {
      return box(parent, surface, ...at, w, h, 0.025, 0.008)
    }
    function flange(parent: Object3D, at: Point, radius = 0.28, axis: 'x' | 'y' | 'z' = 'z') {
      const assembly = group('bolted-flange', parent, ...at)
      if (axis === 'x') assembly.rotation.y = Math.PI / 2
      if (axis === 'y') assembly.rotation.x = -Math.PI / 2
      drum(assembly, steel, 0, 0, 0, radius, 0.095, [Math.PI / 2, 0, 0])
      hoop(assembly, graphite, [0, 0, 0.053], radius * 0.78)
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4
        detail(
          assembly,
          cylinder,
          brass,
          [Math.cos(angle) * radius * 0.79, Math.sin(angle) * radius * 0.79, 0.075],
          [0.036, 0.058, 0.036],
          [Math.PI / 2, 0, 0],
        )
      }
    }
    function valve(parent: Object3D, at: Point, color: Surface) {
      const assembly = group('isolation-valve', parent, ...at)
      drum(assembly, brass, 0, 0.1, 0, 0.12, 0.34)
      drum(assembly, steel, 0, 0.4, 0, 0.035, 0.35)
      hoop(assembly, color, [0, 0.58, 0], 0.24, [Math.PI / 2, 0, 0])
      for (let i = 0; i < 3; i++)
        bar(assembly, color, [0, 0.58, 0], [0.45, 0.035, 0.035], [0, (i * Math.PI) / 3, 0])
    }
    function gauge(parent: Object3D, x: number, y: number, z: number) {
      const assembly = group('pressure-gauge', parent, x, y, z)
      drum(assembly, steel, 0, 0, 0, 0.23, 0.13, [Math.PI / 2, 0, 0])
      drum(assembly, gaugeFace, 0, 0, 0.077, 0.2, 0.025, [Math.PI / 2, 0, 0])
      const needle = group('gauge-needle', assembly, 0, 0, 0.102)
      bar(needle, red, [0, 0.065, 0], [0.019, 0.2, 0.014])
      mesh(needle, sphere, brass, [0, 0, 0.008], [0.035, 0.035, 0.02])
      needles.push(needle)
    }
    function railing(
      parent: Object3D,
      x: number,
      y: number,
      z: number,
      length: number,
      alongX = true,
    ) {
      const assembly = group('safety-railing', parent, x, y, z)
      if (!alongX) assembly.rotation.y = Math.PI / 2
      for (let i = 0; i <= Math.ceil(length / 0.8); i++) {
        const dx = -length / 2 + (i * length) / Math.ceil(length / 0.8)
        bar(assembly, steel, [dx, 0.45, 0], [0.045, 0.9, 0.045])
      }
      for (const h of [0.42, 0.88]) bar(assembly, steel, [0, h, 0], [length, 0.045, 0.045])
      bar(assembly, ochre, [0, 0.1, 0], [length, 0.15, 0.035])
    }
    function tree(x: number, z: number, size = 1) {
      const assembly = group('courtyard-tree', root, x, 0.24, z)
      assembly.scale.setScalar(size)
      box(assembly, cement, 0, 0.13, 0, 1.55, 0.26, 1.5, 0.13)
      box(assembly, soil, 0, 0.28, 0, 1.32, 0.06, 1.28)
      drum(assembly, bark, 0, 1.0, 0, 0.08, 1.7)
      rod(assembly, bark, [0, 1.2, 0], [0.4, 1.9, 0.1], 0.045)
      for (let i = 0; i < 7; i++) {
        const angle = i * 2.4
        detail(
          assembly,
          sphere,
          i % 2 ? leaf : leafLight,
          [Math.cos(angle) * 0.43, 2 + (i % 3) * 0.23, Math.sin(angle) * 0.42],
          [0.56, 0.65, 0.52],
        )
      }
      for (let i = 0; i < 4; i++)
        bar(assembly, teal, [(i - 1.5) * 0.25, 0.35, 0.61], [0.15, 0.06, 0.14])
    }
    function planter(x: number, z: number, length = 2.2) {
      box(root, cement, x, 0.43, z, length, 0.5, 0.8, 0.08)
      box(root, soil, x, 0.69, z, length - 0.16, 0.035, 0.63)
      for (let i = 0; i < Math.ceil(length / 0.4); i++)
        detail(
          root,
          sphere,
          i % 2 ? leaf : leafLight,
          [x - length / 2 + 0.22 + i * 0.4, 0.88, z],
          [0.3, 0.3, 0.3],
        )
    }
    function person(
      name: string,
      parent: Object3D,
      x: number,
      z: number,
      jacket: Surface,
      walking = false,
    ) {
      const assembly = group(name, parent, x, 0.27, z)
      box(assembly, jacket, 0, 0.85, 0, 0.32, 0.46, 0.22, 0.075)
      bar(assembly, ochre, [0, 0.91, 0.119], [0.31, 0.045, 0.015])
      mesh(assembly, sphere, brick, [0, 1.19, 0], [0.12, 0.14, 0.12])
      mesh(assembly, sphere, ochre, [0, 1.3, 0], [0.15, 0.075, 0.15])
      const limbs: Object3D[] = []
      for (const side of [-1, 1]) {
        const leg = group('walking-leg', assembly, side * 0.09, 0.65, 0)
        box(leg, graphite, 0, -0.22, 0, 0.115, 0.44, 0.13, 0.035)
        box(leg, tire, 0, -0.44, 0.045, 0.14, 0.09, 0.24, 0.025)
        const arm = group('walking-arm', assembly, side * 0.22, 1.04, 0)
        box(arm, jacket, 0, -0.19, 0, 0.1, 0.36, 0.13, 0.035)
        mesh(arm, sphere, brick, [0, -0.4, 0], [0.06, 0.065, 0.06])
        limbs.push(leg, arm)
      }
      if (walking) pedestrians.push({ root: assembly, limbs, phase: 0 })
      else {
        limbs[1].rotation.x = -0.65
        limbs[3].rotation.x = -0.4
      }
      return assembly
    }

    // Local station paving retains its original height/scale. Beyond the work
    // yard the shared flat world opens into meadow rather than a raised slab.
    box(root, cement, -0.2, 0.055, -0.85, 25.6, 0.13, 14.9, 0.12)
    // Ground joints, drain slots and a short cut-open utilities trench.
    for (let i = -5; i <= 5; i++) bar(root, graphite, [i * 2.2, 0.127, 1], [0.015, 0.009, 10.7])
    for (const z of [-3.5, 0, 3.5]) bar(root, graphite, [-0.2, 0.128, z], [23, 0.009, 0.015])
    box(root, graphite, 3.7, 0.14, 5.6, 10.3, 0.16, 0.9)
    for (let i = 0; i < 27; i++)
      bar(root, steel, [-1.25 + i * 0.38, 0.24, 5.6], [0.05, 0.035, 0.85])

    const station = group('heating-station', root, -5.0, 0.18, -0.1)
    box(station, cement, 0, 0.12, 0, 14.2, 0.24, 10.3, 0.08).name = 'station-foundation'
    box(station, wall, 0, 2.2, -4.95, 14, 4.4, 0.25)
    box(station, wall, -6.88, 2.2, -1.3, 0.25, 4.4, 7.4)
    box(station, teal, 0, 4.43, -4.38, 14.35, 0.19, 1.7)
    box(station, teal, -6.5, 4.43, -0.95, 1.0, 0.19, 6.5)
    // Open front and right: only low section walls and slender structural posts.
    box(station, brick, -3.7, 0.43, 5.0, 6.8, 0.62, 0.21)
    box(station, brick, 6.9, 0.43, -2.5, 0.21, 0.62, 4.7)
    for (const x of [-6.66, 6.66]) {
      box(station, steel, x, 2.27, 4.75, 0.14, 4.3, 0.14)
      box(station, graphite, x, 0.33, 4.75, 0.38, 0.17, 0.38)
    }
    box(station, teal, 0, 4.45, 4.75, 13.7, 0.16, 0.19)
    for (let i = 0; i < 14; i++) bar(station, ivory, [-6.5 + i, 2.0, -4.796], [0.018, 3.7, 0.012])
    label(station, sign, [-2.2, 3.65, -4.79], 4.2, 0.8)
    // Raised maintenance gantry with open grating, toe boards and a compact stair.
    box(station, graphite, 0.4, 2.8, -3.5, 10.5, 0.14, 1.42)
    for (let i = 0; i < 65; i++)
      bar(station, steel, [-4.7 + i * 0.16, 2.88, -3.5], [0.045, 0.035, 1.3])
    railing(station, 0.4, 2.9, -2.78, 10.5)
    for (const x of [-4.6, 0, 5.1]) bar(station, graphite, [x, 1.5, -3.5], [0.11, 2.7, 0.11])
    const stairs = group('service-stairs', station, 5.8, 0.2, -1.1)
    for (let i = 0; i < 10; i++) {
      bar(stairs, steel, [0, i * 0.27, 1.5 - i * 0.31], [1.15, 0.075, 0.34])
      bar(stairs, ochre, [0, i * 0.27 + 0.05, 1.66 - i * 0.31], [1.15, 0.035, 0.03])
    }
    for (const x of [-0.58, 0.58]) {
      rod(stairs, steel, [x, 0, 1.6], [x, 2.65, -1.45], 0.055)
      rod(stairs, steel, [x, 0.95, 1.6], [x, 3.6, -1.45], 0.032)
      for (let i = 0; i < 4; i++)
        bar(stairs, steel, [x, i * 0.81 + 0.45, 1.6 - i * 0.93], [0.035, 0.9, 0.035])
    }
    // Plate exchanger: compressed stainless plates, tie rods and pressure frames.
    const exchanger = group('plate-heat-exchanger', station, -1.9, 0.28, -0.1)
    box(exchanger, graphite, 0, 0.12, -0.2, 3.7, 0.24, 3.1)
    for (const x of [-1.1, 1.1]) box(exchanger, teal, x, 0.35, -0.25, 0.22, 0.55, 2.6)
    for (let i = 0; i < 35; i++) {
      detail(
        exchanger,
        rounded(2.35, 2.6, 0.045, 0.02),
        i % 2 ? steel : graphite,
        [0, 1.78, -1.17 + i * 0.056],
        [1, 1, 1],
      )
      for (let j = 0; j < 5; j++)
        bar(
          exchanger,
          steel,
          [(j - 2) * 0.39, 1.78, -1.17 + i * 0.056],
          [0.025, 2.45, 0.047],
          [0, 0, 0.16],
        )
    }
    for (const z of [-1.34, 0.88]) {
      box(exchanger, ivory, 0, 1.8, z, 2.77, 3.05, 0.2, 0.12)
      box(exchanger, teal, 0, 1.8, z + 0.115, 2.39, 2.65, 0.055, 0.08)
      for (const x of [-1.18, 1.18])
        for (const y of [0.6, 1.8, 2.98]) {
          drum(exchanger, brass, x, y, z + 0.18, 0.065, 0.12, [Math.PI / 2, 0, 0])
        }
    }
    for (const x of [-1.18, 1.18])
      for (const y of [0.6, 2.98]) rod(exchanger, steel, [x, y, -1.58], [x, y, 1.17], 0.055)
    label(exchanger, serviceSign, [0, 2.02, 1.045], 1.13, 0.28)
    // Two hydraulically separate circuits. Each top port is a supply and each
    // bottom port is a return; the plate pack transfers heat, never water.
    for (const [name, x, y, surface] of [
      ['primary-inlet', -0.8, 2.65, red],
      ['primary-outlet', -0.8, 0.9, blue],
      ['secondary-outlet', 0.8, 2.65, red],
      ['secondary-inlet', 0.8, 0.9, blue],
    ] as const) {
      const port = group(`exchanger-${name}`, exchanger, x, y, 1.41)
      drum(port, surface, 0, 0, -0.24, 0.17, 0.42, [Math.PI / 2, 0, 0])
      flange(port, [0, 0, -0.05])
    }
    // Primary district heating enters and leaves through sleeved wall penetrations.
    pipe('primary-supply', station, supplyPipe, [
      [-6.88, 2.93, 1.9],
      [-2.7, 2.93, 1.9],
      [-2.7, 2.93, 1.31],
    ])
    pipe('primary-return', station, returnPipe, [
      [-2.7, 1.18, 1.31],
      [-2.7, 1.18, 1.9],
      [-6.88, 1.18, 1.9],
    ])
    for (const y of [1.18, 2.93]) {
      drum(station, graphite, -6.72, y, 1.9, 0.27, 0.12, [0, 0, Math.PI / 2])
      flange(station, [-5.0, y, 1.9], 0.255, 'x')
      valve(station, [-5.65, y, 1.9], y > 2 ? red : blue)
    }
    // Secondary supply leaves the upper right port and drops in a clear service
    // aisle, rather than crossing a pump motor or short-circuiting the return.
    pipe('station-supply', station, supplyPipe, [
      [-1.1, 2.93, 1.31],
      [-1.1, 2.93, 2.65],
      [-0.6, 2.93, 2.65],
      [-0.6, 1.1, 2.65],
      [-0.6, 1.1, 4.1],
      [6.8, 1.1, 4.1],
    ])
    // Parallel pumps share a suction header and a separate discharge header.
    pipe('pump-suction-header', station, returnPipe, [
      [6.8, 0.76, 3.3],
      [4.5, 0.76, 3.3],
      [4.5, 1.13, 3.3],
      [4.5, 1.13, -0.55],
      [0.7, 1.13, -0.55],
    ])
    pipe('pump-discharge-header', station, returnPipe, [
      [3.38, 2.4, 0.65],
      [-0.25, 2.4, 0.65],
      [-0.25, 1.18, 0.65],
      [-0.25, 1.18, 1.9],
      [-1.1, 1.18, 1.9],
      [-1.1, 1.18, 1.31],
    ])
    // Two distinct pump skids, finned electric motors and exposed coupling guards.
    for (let index = 0; index < 2; index++) {
      const pump = group(`pump-group-${index}`, station, 0.7 + index * 2.4, 0.25, 1.15)
      box(pump, graphite, 0, 0.13, 0, 1.8, 0.26, 2.65)
      for (const x of [-0.65, 0.65])
        for (const z of [-0.95, 0.95])
          detail(pump, cylinder, brass, [x, 0.29, z], [0.055, 0.05, 0.055])
      box(pump, teal, 0, 0.44, 0.55, 0.82, 0.25, 1.0)
      drum(pump, ivory, 0, 0.95, 0.55, 0.48, 1.1, [Math.PI / 2, 0, 0])
      for (let i = 0; i < 18; i++) {
        const angle = (i * Math.PI) / 9
        bar(
          pump,
          steel,
          [Math.cos(angle) * 0.47, 0.95 + Math.sin(angle) * 0.47, 0.55],
          [0.065, 0.08, 0.9],
          [0, 0, angle],
        )
      }
      box(pump, teal, 0.32, 1.38, 0.45, 0.42, 0.3, 0.46)
      drum(pump, teal, 0, 0.88, -0.5, 0.56, 0.52, [Math.PI / 2, 0, 0])
      hoop(pump, steel, [0, 0.88, -0.22], 0.5)
      drum(pump, steel, 0, 0.95, 1.12, 0.49, 0.1, [Math.PI / 2, 0, 0])
      const rotor = group(index === 0 ? 'pump-rotor' : 'pump-rotor-secondary', pump, 0, 0.95, 1.19)
      for (let i = 0; i < 5; i++) {
        const blade = box(rotor, graphite, 0, 0, 0, 0.7, 0.105, 0.035, 0.025)
        blade.rotation.z = (i * Math.PI) / 5
      }
      drum(rotor, brass, 0, 0, 0.03, 0.11, 0.07, [Math.PI / 2, 0, 0])
      rotors.push(rotor)
      hoop(pump, graphite, [0, 0.95, 1.24], 0.49)
      for (let i = -3; i <= 3; i++)
        bar(
          pump,
          steel,
          [i * 0.12, 0.95, 1.26],
          [0.018, Math.sqrt(0.235 - (i * 0.12) ** 2) * 2, 0.018],
        )
      const suction = group(`pump-${index}-suction`, pump, 0, 0.88, -0.97)
      drum(suction, blue, 0, 0, 0.12, 0.13, 0.24, [Math.PI / 2, 0, 0])
      flange(suction, [0, 0, 0.05], 0.23)
      const discharge = group(`pump-${index}-discharge`, pump, 0.28, 1.62, -0.5)
      drum(discharge, blue, 0, -0.16, 0, 0.13, 0.32)
      flange(discharge, [0, -0.05, 0], 0.23, 'y')
      const x = 0.7 + index * 2.4
      pipe(
        `pump-${index}-suction-branch`,
        station,
        returnPipe,
        [
          [x, 1.13, -0.55],
          [x, 1.13, 0.18],
        ],
        0.13,
      )
      pipe(
        `pump-${index}-discharge-branch`,
        station,
        returnPipe,
        [
          [x + 0.28, 1.87, 0.65],
          [x + 0.28, 2.4, 0.65],
        ],
        0.13,
      )
      // Short check-valve housings sit on the vertical discharge risers.
      drum(station, brass, x + 0.28, 2.12, 0.65, 0.185, 0.2)
      valve(station, [x, 1.13, -0.2], blue)
      // A small pressure tap clears the discharge flange and the header above.
      rod(pump, steel, [0.28, 1.67, -0.5], [-0.45, 1.67, -0.5], 0.025)
      rod(pump, steel, [-0.45, 1.67, -0.5], [-0.45, 1.67, -0.3], 0.025)
      gauge(pump, -0.45, 1.67, -0.3)
      label(pump, serviceSign, [0, 0.14, 1.34], 1.1, 0.18)
    }
    // Expansion vessels, wall cabinets and an ordered maintenance corner.
    for (let i = 0; i < 2; i++) {
      const x = -5.4 + i * 1.45
      drum(station, ivory, x, 1.43, -2.65, 0.5, 2.15)
      mesh(station, sphere, ivory, [x, 2.5, -2.65], [0.5, 0.22, 0.5])
      mesh(station, sphere, ivory, [x, 0.38, -2.65], [0.5, 0.2, 0.5])
      for (const y of [0.6, 2.25]) hoop(station, steel, [x, y, -2.65], 0.51, [Math.PI / 2, 0, 0])
      for (const dx of [-0.3, 0.3]) bar(station, graphite, [x + dx, 0.26, -2.65], [0.13, 0.3, 0.45])
      gauge(station, x, 1.75, -2.12)
      pipe(
        `expansion-vessel-${i}-connection`,
        station,
        blue,
        [
          [x, 0.55, -2.15],
          [x, 0.55, -2.05],
        ],
        0.065,
      )
    }
    // Both vessel branches tee into the pump suction side, behind the exchanger
    // base. This is a static expansion line, so it has no circulation animation.
    pipe(
      'expansion-collector',
      station,
      blue,
      [
        [-5.4, 0.55, -2.05],
        [0.7, 0.55, -2.05],
        [0.7, 0.55, -0.55],
        [0.7, 1.13, -0.55],
      ],
      0.065,
    )
    for (let i = 0; i < 3; i++) {
      const cabinet = group('wall-switchboard', station, 1.2 + i * 1.22, 1.4, -4.65)
      box(cabinet, ivory, 0, 0, 0, 1.04, 1.8, 0.32)
      box(cabinet, teal, 0, 0.38, 0.18, 0.68, 0.42, 0.04)
      for (let j = 0; j < 5; j++)
        bar(cabinet, graphite, [0, -0.4 + j * 0.09, 0.181], [0.65, 0.025, 0.025])
      bar(cabinet, brass, [0.35, -0.05, 0.2], [0.04, 0.23, 0.045])
      for (const x of [-0.2, 0, 0.2])
        detail(cabinet, sphere, x ? lamp : red, [x, 0.03, 0.2], [0.045, 0.045, 0.025])
      rod(station, steel, [1.2 + i * 1.22, 0.55, -4.65], [1.2 + i * 1.22, 0.24, -4.65], 0.045)
    }
    box(station, teal, -5.7, 0.72, 1.2, 1.9, 1.0, 0.8)
    box(station, steel, -5.7, 1.26, 1.2, 2.02, 0.1, 0.94)
    for (let i = 0; i < 4; i++) {
      bar(station, graphite, [-5.7, 0.4 + i * 0.21, 1.62], [1.7, 0.018, 0.025])
      bar(station, brass, [-5.7, 0.48 + i * 0.21, 1.66], [0.4, 0.03, 0.04])
    }
    for (let i = 0; i < 5; i++)
      bar(station, steel, [-6.56, 1.7 + i * 0.2, 0.8], [0.02, 0.035, 0.85])
    box(station, ochre, -5.4, 1.4, 1.2, 0.34, 0.2, 0.32)
    drum(station, red, -6, 0.7, 3.35, 0.19, 0.74)
    hoop(station, steel, [-6, 1.12, 3.35], 0.12, [Math.PI / 2, 0, 0])
    person('maintenance-technician', station, -4.7, 2.65, teal)
    const dosing = group('linked-dosing-machine', station, 4.55, 0.22, -1.0)
    box(dosing, ivory, 0, 0.52, 0, 1.0, 1.0, 0.85)
    box(dosing, teal, 0, 1.1, 0, 0.76, 0.22, 0.7)
    piston = drum(dosing, steel, 0, 1.4, 0, 0.085, 0.48)
    gauge(dosing, 0, 0.65, 0.48)
    // Rooftop utilities sit on the retained roof strip, never over the hero equipment.
    box(station, ivory, -3.5, 4.8, -4.3, 2.1, 0.6, 1.2)
    for (let i = 0; i < 10; i++)
      bar(station, graphite, [-4.34 + i * 0.18, 4.83, -3.68], [0.06, 0.4, 0.025])
    drum(station, graphite, 1.4, 4.68, -4.35, 0.58, 0.25)
    const fan = group('roof-fan', station, 1.4, 4.85, -4.35)
    for (let i = 0; i < 4; i++) {
      const blade = box(fan, steel, 0, 0, 0, 0.94, 0.045, 0.16, 0.035)
      blade.rotation.y = (i * Math.PI) / 4
    }
    rotors.push(fan)
    hoop(station, steel, [1.4, 4.91, -4.35], 0.6, [Math.PI / 2, 0, 0])
    drum(station, steel, -5.5, 4.99, -4.35, 0.17, 0.95)
    drum(station, graphite, -5.5, 5.49, -4.35, 0.25, 0.08)
    for (let i = 0; i < 5; i++) {
      const vapor = new MeshBasicMaterial({
        color: '#d8ddd3',
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      })
      materials.add(vapor)
      const puff = mesh(root, sphere, vapor, [0, 0, 0])
      puff.name = `steam-${i}`
      puff.castShadow = puff.receiveShadow = false
      puffs.push({ object: puff, material: vapor, phase: i / 5 })
    }
    for (const x of [-4.3, 2.4]) {
      box(station, graphite, x, 4.1, -3.8, 1.1, 0.1, 0.16)
      box(station, lamp, x, 4.04, -3.8, 0.94, 0.035, 0.13)
      const light = new PointLight('#ffd79a', 0, 7, 2)
      light.visible = false
      light.position.set(x, 3.8, -3.3)
      station.add(light)
      lights.push(light)
    }

    function apartment(index: number, x: number, z: number, w: number, d: number, floors: number) {
      const assembly = group(`apartment-${index}`, root, x, 0.18, z)
      const h = floors * 1.25 + 0.7
      box(assembly, cement, 0, 0.13, 0, w + 0.65, 0.26, d + 0.65)
      box(assembly, index ? wall : ivory, 0, h / 2 + 0.18, 0, w, h, d, 0.06)
      box(assembly, index ? brick : teal, -w / 2 + 0.47, h / 2, 0.02, 0.82, h, d + 0.08)
      box(assembly, graphite, 0, h + 0.2, 0, w - 0.16, 0.1, d - 0.16)
      for (const side of [-1, 1]) {
        box(assembly, cement, (side * w) / 2, h + 0.38, 0, 0.14, 0.4, d + 0.12)
        box(assembly, cement, 0, h + 0.38, (side * d) / 2, w, 0.4, 0.14)
      }
      const columns = index ? 2 : 3
      for (let row = 0; row < floors; row++) {
        const y = 1.0 + row * 1.25
        for (let col = 0; col < columns; col++) {
          const dx = (col - (columns - 1) / 2) * 1.5 + 0.2
          bar(assembly, teal, [dx, y, d / 2 + 0.03], [1.01, 0.99, 0.08])
          bar(
            assembly,
            (row + col + index) % 4 ? glass : window,
            [dx, y, d / 2 + 0.08],
            [0.88, 0.85, 0.03],
          )
          bar(assembly, ivory, [dx, y, d / 2 + 0.105], [0.035, 0.85, 0.025])
          bar(assembly, ivory, [dx, y - 0.14, d / 2 + 0.105], [0.9, 0.03, 0.025])
          if (row > 0 && (col !== 1 || index)) {
            bar(assembly, cement, [dx, y - 0.5, d / 2 + 0.38], [1.25, 0.12, 0.85])
            bar(assembly, teal, [dx, y - 0.13, d / 2 + 0.77], [1.2, 0.04, 0.045])
            for (let i = 0; i < 6; i++)
              bar(
                assembly,
                steel,
                [dx - 0.53 + i * 0.21, y - 0.31, d / 2 + 0.77],
                [0.025, 0.36, 0.025],
              )
            if ((row + col) % 3 === 0) {
              bar(assembly, brick, [dx + 0.25, y - 0.34, d / 2 + 0.55], [0.4, 0.2, 0.25])
              detail(assembly, sphere, leaf, [dx + 0.25, y - 0.2, d / 2 + 0.55], [0.25, 0.17, 0.2])
            }
          }
        }
        for (let col = 0; col < 3; col++) {
          const dz = (col - 1) * 1.35
          bar(assembly, teal, [w / 2 + 0.03, y, dz], [0.08, 0.95, 0.9])
          bar(assembly, (row + col) % 3 ? glass : window, [w / 2 + 0.08, y, dz], [0.03, 0.82, 0.76])
          bar(assembly, ivory, [w / 2 + 0.11, y, dz], [0.025, 0.82, 0.035])
          if ((row + col) % 2 === 0) {
            bar(assembly, ivory, [w / 2 + 0.28, y - 0.42, dz], [0.43, 0.34, 0.58])
            for (let i = 0; i < 4; i++)
              bar(assembly, graphite, [w / 2 + 0.51, y - 0.5 + i * 0.055, dz], [0.015, 0.02, 0.48])
          }
        }
        bar(assembly, cement, [0, y - 0.56, d / 2 + 0.04], [w, 0.055, 0.07])
      }
      box(assembly, graphite, 0.15, 0.7, d / 2 + 0.08, 0.85, 1.2, 0.16)
      box(assembly, glass, 0.15, 0.87, d / 2 + 0.18, 0.65, 0.8, 0.025)
      box(assembly, teal, 0.15, 1.52, d / 2 + 0.45, 1.7, 0.13, 1.0)
      for (let i = 0; i < 3; i++)
        bar(assembly, cement, [0.15, 0.16 - i * 0.04, d / 2 + 0.4 + i * 0.18], [1.5, 0.13, 0.3])
      box(assembly, ivory, -0.6, h + 0.75, -0.7, 1.65, 0.9, 1.35)
      for (let i = 0; i < 7; i++)
        bar(assembly, graphite, [-1.2 + i * 0.2, h + 0.76, 0], [0.065, 0.55, 0.025])
      drum(assembly, steel, 1.05, h + 0.75, -0.5, 0.35, 0.85)
      drum(assembly, teal, 1.05, h + 1.2, -0.5, 0.42, 0.08)
      const solar = group('roof-solar-array', assembly, 0.3, h + 0.6, 1.0)
      solar.rotation.x = -0.24
      box(solar, steel, 0, 0, 0, 2.3, 0.08, 1.0)
      for (let i = 0; i < 6; i++)
        bar(solar, glass, [-0.94 + i * 0.38, 0.055, 0], [0.34, 0.025, 0.9])
      const meter = group(`building-meter-${index}`, assembly, -w / 2 + 0.65, 1.3, d / 2 + 0.42)
      box(meter, ivory, 0, 0, 0, 0.55, 0.8, 0.34)
      box(meter, graphite, 0, 0, -0.29, 0.38, 0.65, 0.25)
      box(meter, glass, 0, 0.12, 0.19, 0.36, 0.22, 0.025)
      for (const side of [-1, 1]) {
        const port = group(
          `building-${index}-${side < 0 ? 'supply' : 'return'}-port`,
          meter,
          side * 0.17,
          -0.68,
          0,
        )
        rod(port, side < 0 ? red : blue, [0, 0, 0], [0, 0.28, 0], 0.065)
        flange(port, [0, 0.04, 0], 0.11, 'y')
      }
      group(`building-${index}-data-port`, meter, 0, 0.12, 0.215)
      return new Vector3(x - w / 2 + 0.65, 1.6, z + d / 2 + 0.635)
    }
    const meterA = apartment(0, 1.3, -6.6, 5.8, 4.0, 5)
    const meterB = apartment(1, 8.35, -3.2, 4.25, 5.3, 6)
    // A compact gateway receives both meter paths. These are deliberate data paths,
    // kept low over the utility corridor instead of flying above the architecture.
    const gateway = group('collection-gateway', root, 4.6, 0.22, 1.0)
    box(gateway, cement, 0, 0.12, 0, 1.45, 0.24, 1.0)
    box(gateway, ivory, 0, 0.95, 0, 0.85, 1.45, 0.6)
    box(gateway, teal, 0, 1.73, 0, 0.98, 0.12, 0.72)
    box(gateway, glass, 0, 1.22, 0.32, 0.57, 0.28, 0.035)
    for (let i = 0; i < 4; i++)
      bar(gateway, graphite, [0, 0.55 + i * 0.1, 0.32], [0.55, 0.035, 0.025])
    rod(gateway, graphite, [0.27, 1.76, 0], [0.27, 2.5, 0], 0.025)
    const receiver = group('gateway-data-port', gateway, 0.27, 2.52, 0)
    drum(receiver, graphite, 0, 0, 0, 0.075, 0.07)
    drum(receiver, ivory, 0, 0.042, 0, 0.06, 0.018)
    const destination = new Vector3(4.87, 2.74, 1.0)
    for (const [index, start] of [meterA, meterB].entries())
      collectionSignals.push(
        buildCollectionSignal({
          index,
          start,
          destination,
          parent: root,
          ownGeometry,
          ownMaterial,
        }),
      )
    // Paired mains and actual building service connections. Smaller branches
    // pass below the other main with visible vertical clearance at crossings.
    pipe('district-supply', root, supplyPipe, [
      [1.8, 1.28, 4],
      [8.1, 1.28, 4],
      [8.1, 1.28, 3.5],
    ])
    pipe(
      'building-1-supply-branch',
      root,
      supplyPipe,
      [
        [8.1, 1.28, 3.5],
        [8.1, 1.28, 2.45],
        [8.1, 0.22, 2.45],
        [8.1, 0.22, 0.45],
        [6.705, 0.22, 0.45],
        [6.705, 0.22, -0.13],
        [6.705, 0.8, -0.13],
      ],
      0.065,
    )
    pipe('district-return', root, returnPipe, [
      [8.7, 0.94, 2.7],
      [8.7, 0.94, 3.2],
      [1.8, 0.94, 3.2],
    ])
    pipe(
      'building-1-return-branch',
      root,
      returnPipe,
      [
        [7.045, 0.8, -0.13],
        [7.045, 0.22, -0.13],
        [7.045, 0.22, 0.05],
        [8.7, 0.22, 0.05],
        [8.7, 0.22, 2.2],
        [8.7, 0.94, 2.2],
        [8.7, 0.94, 2.7],
      ],
      0.065,
    )
    pipe(
      'building-0-supply-branch',
      root,
      supplyPipe,
      [
        [2.65, 1.28, 4],
        [2.65, 1.28, 3.75],
        [2.65, 0.55, 3.75],
        [2.65, 0.55, -3.8],
        // Cross above the low section wall, then return below the meter ports.
        [2.65, 1.1, -3.8],
        [1.35, 1.1, -3.8],
        [1.35, 0.55, -3.8],
        [-1.12, 0.55, -3.8],
        [-1.12, 0.55, -4.18],
        [-1.12, 0.8, -4.18],
      ],
      0.065,
    )
    pipe(
      'building-0-return-branch',
      root,
      returnPipe,
      [
        [-0.78, 0.8, -4.18],
        [-0.78, 0.55, -4.18],
        [-0.78, 0.55, -3.95],
        [1.35, 0.55, -3.95],
        [1.35, 1.1, -3.95],
        [3.2, 1.1, -3.95],
        [3.2, 0.55, -3.95],
        [3.2, 0.55, 2.85],
        [3.2, 0.94, 2.85],
        [3.2, 0.94, 3.2],
      ],
      0.065,
    )
    root.updateMatrixWorld(true)
    for (const [reference, target, endpoint] of [
      ['station-supply', 'district-supply', 0],
      ['district-supply', 'building-0-supply-branch', 0],
      ['district-supply', 'building-1-supply-branch', 0],
      ['building-1-return-branch', 'district-return', 0],
      ['district-return', 'building-0-return-branch', 1],
      ['district-return', 'pump-suction-header', 0],
      ['pump-suction-header', 'pump-0-suction-branch', 0],
      ['pump-suction-header', 'pump-1-suction-branch', 0],
      ['pump-discharge-header', 'pump-0-discharge-branch', 1],
      ['pump-discharge-header', 'pump-1-discharge-branch', 1],
    ] as const)
      alignPipeFlow(reference, target, endpoint)
    const reducer = ownGeometry(new CylinderGeometry(0.16, 0.065, 0.28, 12))
    mesh(root, reducer, red, [8.1, 1.28, 3.5]).rotation.x = Math.PI / 2
    mesh(root, reducer, blue, [8.7, 0.94, 2.7]).rotation.x = Math.PI / 2
    for (const [x, y, z, surface] of [
      [2.65, 1.28, 4, red],
      [3.2, 0.94, 3.2, blue],
    ] as const)
      drum(root, surface, x, y, z, 0.105, 0.32, [Math.PI / 2, 0, 0])
    for (const x of [0.8, 3.3, 5.9]) {
      box(station, cement, x, 0.3, 4.1, 0.45, 0.12, 0.5)
      rod(station, graphite, [x, 0.36, 4.1], [x, 0.93, 4.1], 0.055)
      drum(station, steel, x, 1.1, 4.1, 0.18, 0.12, [0, 0, Math.PI / 2])
    }
    // The higher discharge header is supported between, clear of both skids.
    box(station, cement, 1.9, 0.3, 0.65, 0.42, 0.12, 0.42)
    rod(station, graphite, [1.9, 0.36, 0.65], [1.9, 2.24, 0.65], 0.045)
    for (const x of [3.7, 5.8, 7.3]) {
      for (const [y, z, surface] of [
        [1.28, 4, red],
        [0.94, 3.2, blue],
      ] as const) {
        flange(root, [x, y, z], 0.255, 'x')
        // Individual piers/saddles touch each pipe rather than float between them.
        box(root, cement, x, 0.24, z, 0.48, 0.22, 0.55)
        rod(root, graphite, [x, 0.35, z], [x, y - 0.17, z], 0.055)
        drum(root, steel, x, y, z, 0.19, 0.12, [0, 0, Math.PI / 2])
        if (x === 5.8) valve(root, [x + 0.4, y, z], surface)
      }
    }

    // Street furniture and landscaping occupy the remaining ground without clutter.
    for (const [x, z, size] of [
      [-10.8, 5.55, 0.85],
      [-7.5, 5.6, 0.72],
      [5.6, 5.5, 0.85],
      [9.5, 5.55, 0.8],
      [5.1, -7.4, 0.8],
    ] as const)
      tree(x, z, size)
    planter(5.4, -1.5, 1.5)
    planter(6.7, 1.2, 2.0)
    planter(-0.5, -2.55, 1.7)
    for (const x of [-2.6, 1.6]) {
      const bench = group('street-bench', root, x, 0.2, 5.75)
      for (const dx of [-0.65, 0.65]) bar(bench, graphite, [dx, 0.25, 0], [0.08, 0.5, 0.5])
      for (let i = 0; i < 4; i++) bar(bench, bark, [0, 0.52, -0.22 + i * 0.14], [1.7, 0.065, 0.105])
      for (let i = 0; i < 3; i++) bar(bench, bark, [0, 0.77 + i * 0.13, -0.26], [1.7, 0.095, 0.06])
    }
    for (const [x, z] of [
      [-11.8, 6.2],
      [7.7, 6.2],
      [10.8, -7.5],
    ]) {
      drum(root, graphite, x, 1.7, z, 0.045, 3.1)
      rod(root, graphite, [x, 3.23, z], [x + 0.45, 3.4, z], 0.035)
      box(root, graphite, x + 0.5, 3.38, z, 0.5, 0.09, 0.2)
      box(root, lamp, x + 0.5, 3.32, z, 0.38, 0.025, 0.15)
      const light = new PointLight('#ffdb9d', 0, 6, 2)
      light.visible = false
      light.position.set(x + 0.45, 3.2, z)
      root.add(light)
      lights.push(light)
    }
    const walker = person('patrol-figure', root, 0, 0, teal, true)
    // Stay on the raised station slab and west of the front support post.
    const walkingPath = curve(
      [
        [-4.6, 0.26, 4.65],
        [-1, 0.26, 4.65],
        [0.3, 0.26, 4.65],
        [0.7, 0.26, 4.75],
        [-0.7, 0.26, 4.8],
        [-3.7, 0.26, 4.8],
      ],
      true,
    )
    travel(walker, walkingPath, 55, 0, true, false, Math.PI / 2)
    person('resident-figure', root, 7.4, 0.3, brick)

    const van = group('utility-van')
    box(van, graphite, 0, 0.38, 0, 2.5, 0.22, 1.2)
    box(van, ivory, -0.4, 1.02, 0, 1.75, 1.18, 1.28, 0.16)
    box(van, ivory, 0.77, 0.83, 0, 0.95, 0.8, 1.24, 0.14)
    box(van, glass, 0.72, 1.19, 0, 0.63, 0.44, 1.26, 0.09)
    box(van, ivory, 1.05, 1.0, 0, 0.35, 0.2, 1.25, 0.06)
    for (const side of [-1, 1]) {
      box(van, teal, -0.2, 0.86, side * 0.65, 2.1, 0.16, 0.025)
      const plate = label(van, vanSign, [-0.45, 1.24, side * 0.655], 1.2, 0.3)
      if (side < 0) plate.rotation.y = Math.PI
      bar(van, steel, [0.07, 1.01, side * 0.68], [0.16, 0.035, 0.035])
      bar(van, ivory, [0.82, 1.2, side * 0.65], [0.045, 0.44, 0.035])
      box(van, graphite, 0.98, 1.04, side * 0.77, 0.2, 0.16, 0.15)
      for (const x of [-0.82, 0.8]) {
        const wheel = group('vehicle-wheel', van, x, 0.39, side * 0.64)
        drum(wheel, tire, 0, 0, 0, 0.32, 0.17, [Math.PI / 2, 0, 0])
        drum(wheel, steel, 0, 0, side * 0.095, 0.17, 0.025, [Math.PI / 2, 0, 0])
        for (let i = 0; i < 5; i++)
          detail(
            wheel,
            cylinder,
            graphite,
            [Math.cos(i * Math.PI * 0.4) * 0.11, Math.sin(i * Math.PI * 0.4) * 0.11, side * 0.115],
            [0.025, 0.015, 0.025],
            [Math.PI / 2, 0, 0],
          )
        wheels.push(wheel)
      }
      box(van, lamp, 1.26, 0.85, side * 0.42, 0.035, 0.18, 0.22)
      box(van, red, -1.29, 0.76, side * 0.48, 0.035, 0.25, 0.15)
    }
    box(van, graphite, 1.29, 0.55, 0, 0.08, 0.14, 1.25)
    for (const z of [-0.4, 0.4]) bar(van, graphite, [-0.4, 1.68, z], [1.45, 0.055, 0.045])
    for (let i = 0; i < 7; i++) bar(van, steel, [-1.0 + i * 0.2, 1.73, 0], [0.045, 0.04, 0.75])
    const { vehiclePath } = buildDioramaLandscape({
      root,
      cylinder,
      sphere,
      group,
      material,
      ownGeometry,
      mesh,
      bar,
      detail,
      rod,
      hoop,
      curve,
      travel,
      person,
      wings,
      wheels,
      surfaces: {
        ivory,
        cement,
        teal,
        steel,
        graphite,
        red,
        brass,
        ochre,
        white,
        glass,
        window,
        wall,
        brick,
        bark,
        leaf,
        leafLight,
        soil,
        tire,
        asphalt,
      },
    })
    // Path height 0.15 + tyre bottom 0.07 must meet the asphalt at 0.1375.
    travel(van, vehiclePath, 120, 0.06, true, false, 0, -0.0825)

    for (const batch of batches.values()) {
      const value = new InstancedMesh(batch.shape, batch.material, batch.transforms.length)
      instances.add(value)
      value.name = 'architectural-details'
      batch.transforms.forEach((elements, index) => {
        dummy.matrix.fromArray(elements)
        value.setMatrixAt(index, dummy.matrix)
      })
      value.instanceMatrix.needsUpdate = true
      value.castShadow = value.receiveShadow = true
      batch.parent.add(value)
    }
    batches.clear()
    consolidateStaticGeometry()
    update(0)
    return { root, update, setTheme, dispose }
  } catch (error) {
    dispose()
    throw error
  }

  function consolidateStaticGeometry() {
    // Keep articulated assemblies local, while drawing identical static parts
    // together across the site. Every original transform and material survives.
    const animated = new Set<Object3D>([
      ...motions.map((motion) => motion.object),
      ...rotors,
      ...needles,
      ...wheels,
      ...wings,
      ...pedestrians.flatMap((pedestrian) => pedestrian.limbs),
      ...puffs.map((puff) => puff.object),
      ...(piston ? [piston] : []),
    ])
    const staticBatches = new Map<string, { parent: Object3D; objects: Mesh[] }>()
    root.updateMatrixWorld(true)
    root.traverse((object) => {
      if (!(object instanceof Mesh) || Array.isArray(object.material)) return
      if (object.name && object.name !== 'architectural-details') return
      for (let parent: Object3D | null = object; parent; parent = parent.parent)
        if (animated.has(parent)) return
      let owner: Object3D = root
      for (let parent = object.parent; parent && parent !== root; parent = parent.parent)
        if (parent.userData.district === true) owner = parent
      const key = `${owner.id}/${object.geometry.id}/${object.material.uuid}/${object.castShadow}/${object.receiveShadow}`
      const batch = staticBatches.get(key)
      if (batch) batch.objects.push(object)
      else staticBatches.set(key, { parent: owner, objects: [object] })
    })
    const matrix = new Matrix4()
    const inverse = new Matrix4()
    for (const { parent, objects: batch } of staticBatches.values()) {
      if (batch.length < 2) continue
      const first = batch[0]
      const count = batch.reduce(
        (sum, object) => sum + (object instanceof InstancedMesh ? object.count : 1),
        0,
      )
      const merged = new InstancedMesh(first.geometry, first.material, count)
      instances.add(merged)
      merged.name = 'architectural-details'
      merged.castShadow = first.castShadow
      merged.receiveShadow = first.receiveShadow
      let index = 0
      inverse.copy(parent.matrixWorld).invert()
      for (const object of batch) {
        if (object instanceof InstancedMesh) {
          for (let i = 0; i < object.count; i++) {
            object.getMatrixAt(i, matrix)
            matrix.premultiply(object.matrixWorld).premultiply(inverse)
            merged.setMatrixAt(index++, matrix)
          }
          object.dispose()
          instances.delete(object)
        } else {
          matrix.multiplyMatrices(inverse, object.matrixWorld)
          merged.setMatrixAt(index++, matrix)
        }
        object.removeFromParent()
      }
      merged.instanceMatrix.needsUpdate = true
      parent.add(merged)
    }
  }

  function update(elapsed: number) {
    if (disposed) return
    const time = Number.isFinite(elapsed) ? elapsed : 0
    for (const flow of pipeFlows) flow.update(time)
    for (const signal of collectionSignals) signal.update(time)
    for (const motion of motions) {
      const t = (((time / motion.duration + motion.phase) % 1) + 1) % 1
      const at = (motion.reverse ? 1 - t : t) * 256
      const index = Math.min(255, Math.floor(at))
      const blend = at - index
      const j = index * 3
      const p = motion.points
      motion.object.position.set(
        p[j] + (p[j + 3] - p[j]) * blend,
        p[j + 1] + (p[j + 4] - p[j + 1]) * blend + motion.heightOffset,
        p[j + 2] + (p[j + 5] - p[j + 2]) * blend,
      )
      if (motion.tangents) {
        const k = index * 2
        const tangents = motion.tangents
        const dx = tangents[k] + (tangents[k + 2] - tangents[k]) * blend
        const dz = tangents[k + 1] + (tangents[k + 3] - tangents[k + 1]) * blend
        motion.object.rotation.y = Math.atan2(-dz, dx) + motion.headingOffset
      }
    }
    for (let i = 0; i < rotors.length; i++) {
      if (rotors[i].name === 'roof-fan') rotors[i].rotation.y = time * 1.15
      else rotors[i].rotation.z = time * 1.6
    }
    for (let i = 0; i < needles.length; i++)
      needles[i].rotation.z = -0.5 + Math.sin(time * 0.52 + i * 0.8) * 0.22
    if (piston) piston.position.y = 1.4 + Math.sin(time * 1.6) * 0.12
    for (const pedestrian of pedestrians) {
      const stride = Math.sin(time * 3.6 + pedestrian.phase) * 0.38
      pedestrian.limbs[0].rotation.x = stride
      pedestrian.limbs[1].rotation.x = -stride * 0.65
      pedestrian.limbs[2].rotation.x = -stride
      pedestrian.limbs[3].rotation.x = stride * 0.65
    }
    for (const wheel of wheels) wheel.rotation.z = -time * 1.8
    for (let i = 0; i < wings.length; i++)
      wings[i].rotation.x = Math.sin(time * 1.7 + Math.floor(i / 2) * 0.7) * 0.17 * (i % 2 ? 1 : -1)
    for (const puff of puffs) {
      const phase = (((time / 7 + puff.phase) % 1) + 1) % 1
      puff.object.position.set(-10.5 + phase * 0.65, 5.67 + phase * 1.65, -4.45 + phase * 0.25)
      puff.object.scale.setScalar(0.13 + phase * 0.35)
      puff.material.opacity = Math.sin(phase * Math.PI) * 0.105
    }
  }

  function setTheme(dark: boolean) {
    if (disposed) return
    for (const entry of palette) {
      entry.material.color.set(dark ? entry.night : entry.day)
      if (entry.material instanceof MeshPhysicalMaterial)
        entry.material.emissiveIntensity = entry.glow ? (dark ? entry.glow : 0.18) : 0
    }
    for (const flow of pipeFlows) flow.setTheme(dark)
    for (const signal of collectionSignals) signal.setTheme(dark)
    // Zero intensity still includes a light in Three's material light loops.
    // Remove dormant daytime lamps from those loops without changing the image.
    for (const light of lights) {
      light.visible = dark
      light.intensity = dark ? 12 : 0
    }
  }
}
