import {
  BufferGeometry,
  Curve,
  Float32BufferAttribute,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  Vector3,
} from 'three'
import type { Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, Object3D } from 'three'

type Point = [number, number, number]
type Surface = MeshPhysicalMaterial | MeshBasicMaterial
interface LandscapeKit {
  root: Group
  cylinder: BufferGeometry
  sphere: BufferGeometry
  group(name: string, parent?: Object3D, x?: number, y?: number, z?: number): Group
  material(
    day: string,
    roughness?: number,
    metalness?: number,
    night?: string,
    glow?: number,
  ): MeshPhysicalMaterial
  ownGeometry<T extends BufferGeometry>(geometry: T): T
  mesh(parent: Object3D, shape: BufferGeometry, surface: Surface, at: Point, scale?: Point): Mesh
  bar(parent: Object3D, surface: Surface, at: Point, scale: Point, rotation?: Point): void
  detail(
    parent: Object3D,
    shape: BufferGeometry,
    surface: Surface,
    at: Point,
    scale: Point,
    rotation?: Point,
  ): void
  rod(parent: Object3D, surface: Surface, from: Point, to: Point, radius?: number): Mesh
  hoop(parent: Object3D, surface: Surface, at: Point, radius: number, rotation?: Point): Mesh
  curve(points: Point[], closed?: boolean): Curve<Vector3>
  travel(
    object: Object3D,
    path: Curve<Vector3>,
    duration: number,
    phase?: number,
    orient?: boolean,
    reverse?: boolean,
    headingOffset?: number,
    heightOffset?: number,
  ): void
  person(
    name: string,
    parent: Object3D,
    x: number,
    z: number,
    jacket: Surface,
    walking?: boolean,
  ): Group
  surfaces: Record<
    | 'ivory'
    | 'cement'
    | 'teal'
    | 'steel'
    | 'graphite'
    | 'red'
    | 'brass'
    | 'ochre'
    | 'white'
    | 'glass'
    | 'window'
    | 'wall'
    | 'brick'
    | 'bark'
    | 'leaf'
    | 'leafLight'
    | 'soil'
    | 'tire'
    | 'asphalt',
    Surface
  >
  wings: Object3D[]
  wheels: Object3D[]
}

/** Parallel lanes follow the ribbon normal, including through bends. */
class PromenadeLane extends Curve<Vector3> {
  private readonly tangent = new Vector3()

  constructor(
    private readonly center: Curve<Vector3>,
    private readonly offset: number,
  ) {
    super()
  }

  override getPoint(t: number, point = new Vector3()) {
    this.center.getPoint(t, point)
    this.center.getTangent(t, this.tangent)
    const length = Math.hypot(this.tangent.x, this.tangent.z) || 1
    point.x -= (this.tangent.z / length) * this.offset
    point.z += (this.tangent.x / length) * this.offset
    return point
  }
}

/** The station keeps its original metre scale; only the inhabited land grows.
 * District roots retain their geometry through the caller's static batching. */
export function buildDioramaLandscape(kit: LandscapeKit) {
  const {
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
    surfaces: s,
  } = kit
  const grass = material('#879b7a', 1, 0, '#536d60')
  const meadow = material('#a4ad87', 1, 0, '#637b67')
  const grove = material('#6f896f', 1, 0, '#496659')
  const gravel = material('#c8c0a7', 1, 0, '#838f84')
  const water = material('#739c98', 0.28, 0.12, '#416d73')
  const waterGlint = material('#b5c6b6', 0.4, 0, '#6c9691')
  const reed = material('#a1a575', 1, 0, '#708467')
  const bloom = material('#cfb397', 1, 0, '#9b9e83')
  const district = (name: string, x = 0, z = 0) => {
    const value = group(name, root, x, 0, z)
    value.userData.district = true
    return value
  }
  function patch(
    parent: Object3D,
    name: string,
    points: [number, number][],
    surface: Surface,
    y = 0.115,
  ) {
    const shape = new Shape()
    points.forEach(([x, z], i) => (i ? shape.lineTo(x, -z) : shape.moveTo(x, -z)))
    shape.closePath()
    const value = mesh(parent, ownGeometry(new ShapeGeometry(shape)), surface, [0, y, 0])
    value.rotation.x = -Math.PI / 2
    value.name = name
    value.castShadow = false
    return value
  }
  // A flat, irregular meadow surface meets the parent's world floor. No plinth,
  // retaining wall or thin elevated tabletop; low berms soften the open edges.
  const terrain = district('natural-terrain')
  patch(
    terrain,
    'ground-apron',
    [
      [-31, -13],
      [-28, -21],
      [-19, -24],
      [-9, -25],
      [4, -24.3],
      [16, -25],
      [25, -23],
      [29, -17],
      [30.5, -7],
      [31.5, 3],
      [30.5, 12],
      [27, 20],
      [18, 24],
      [7, 25],
      [-5, 24.5],
      [-17, 25],
      [-26, 21],
      [-30, 14],
      [-31.5, 3],
    ],
    grass,
    0.1,
  )
  patch(
    terrain,
    'north-meadow',
    [
      [-28, -19],
      [-19, -22.7],
      [-5, -23.3],
      [9, -22],
      [17, -23],
      [19, -19],
      [13, -11],
      [1, -11],
      [-13, -10],
      [-25, -12],
    ],
    meadow,
  )
  patch(
    terrain,
    'west-grove-floor',
    [
      [-30, -10],
      [-25, -14],
      [-23, -8],
      [-24, 1],
      [-22, 5],
      [-26, 6],
      [-30, 2],
    ],
    grove,
  )
  patch(
    terrain,
    'southern-meadow',
    [
      [-27, 15],
      [-23, 12],
      [-14, 12],
      [-6, 14],
      [3, 12.5],
      [16, 13],
      [24, 17],
      [23, 21],
      [15, 23.5],
      [5, 24],
      [-6, 23],
      [-17, 23.5],
      [-25, 20],
    ],
    meadow,
  )
  const bermGeometry = ownGeometry(new SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2))
  for (const [x, z, w, d] of [
    [-27, -16, 3.8, 5],
    [-27, 17, 3.1, 4.5],
    [-17, 22.6, 6, 1.8],
    [6, 23.6, 8, 1.1],
    [26, 18, 2.8, 3.2],
    [27, -18, 2, 3.5],
  ] as const) {
    const berm = mesh(terrain, bermGeometry, grass, [x, 0.1, z], [w, 0.13, d])
    berm.castShadow = false
  }

  // A genuine through street crosses the site; turning stays within the tarmac.
  // The north/south side roads of the old closed perimeter are intentionally gone.
  const street = district('neighborhood-street')
  bar(street, s.asphalt, [0, 0.12, 8.8], [61, 0.035, 4.7])
  for (const z of [6.22, 11.38]) {
    bar(street, gravel, [0, 0.12, z], [60.5, 0.035, 0.4])
    for (let x = -28; x <= 28; x += 1.4)
      bar(street, s.ivory, [x, 0.17, z + (z < 8 ? 0.24 : -0.24)], [1.34, 0.1, 0.12])
  }
  for (let x = -29; x <= 29; x += 2.2) bar(street, s.white, [x, 0.146, 8.8], [0.85, 0.01, 0.065])
  for (const x of [-14, 13.3])
    for (let i = 0; i < 7; i++) bar(street, s.white, [x, 0.147, 7.02 + i * 0.59], [0.7, 0.01, 0.29])
  for (const x of [-16, 17]) {
    bar(street, s.cement, [x, 0.23, 5.7], [0.8, 0.26, 0.55])
    for (let i = 0; i < 5; i++)
      bar(street, s.graphite, [x - 0.3 + i * 0.15, 0.37, 5.7], [0.05, 0.02, 0.4])
  }
  const vehiclePath = curve(
    [
      [-23, 0.15, 7.5],
      [-12, 0.15, 7.5],
      [0, 0.15, 7.5],
      [12, 0.15, 7.5],
      [23, 0.15, 7.5],
      [24.3, 0.15, 8.8],
      [23, 0.15, 10.1],
      [12, 0.15, 10.1],
      [0, 0.15, 10.1],
      [-12, 0.15, 10.1],
      [-23, 0.15, 10.1],
      [-24.3, 0.15, 8.8],
    ],
    true,
  )

  // Winding paths are flat ribbons, not tubes sunk into the soil. The same
  // sampled centreline defines both actor lanes, so they cannot cut corners.
  const paths = district('park-paths')
  function ribbon(name: string, points: Point[], width: number, closed = false, surface = gravel) {
    const path = curve(points, closed)
    const positions: number[] = []
    const indices: number[] = []
    const point = new Vector3()
    const tangent = new Vector3()
    for (let i = 0; i <= 160; i++) {
      path.getPointAt(i / 160, point)
      path.getTangentAt(i / 160, tangent)
      const length = Math.hypot(tangent.x, tangent.z) || 1
      const dx = ((-tangent.z / length) * width) / 2
      const dz = ((tangent.x / length) * width) / 2
      positions.push(point.x + dx, point.y, point.z + dz, point.x - dx, point.y, point.z - dz)
      if (i < 160) {
        const j = i * 2
        indices.push(j, j + 2, j + 1, j + 1, j + 2, j + 3)
      }
    }
    const geometry = ownGeometry(new BufferGeometry())
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const value = mesh(paths, geometry, surface, [0, 0, 0])
    value.name = name
    value.castShadow = false
    return path
  }
  const parkLoop = ribbon(
    'meadow-promenade',
    [
      [-10, 0.15, 14],
      [-2, 0.15, 12.8],
      [7, 0.15, 14],
      [14, 0.15, 16.5],
      [14, 0.15, 20],
      [5, 0.15, 22],
      [-5, 0.15, 21],
      [-11, 0.15, 18],
    ],
    1.45,
    true,
  )
  ribbon(
    'park-entry-west',
    [
      [-14, 0.15, 11.6],
      [-14, 0.15, 13.5],
      [-11, 0.15, 15.5],
    ],
    1.7,
  )
  ribbon(
    'park-entry-east',
    [
      [13.3, 0.15, 11.6],
      [11.8, 0.15, 13],
      [12, 0.15, 15.5],
    ],
    1.65,
  )
  ribbon(
    'cafe-walk',
    [
      [13.3, 0.15, 6.25],
      [14.4, 0.15, 4.8],
      [16, 0.15, 4.3],
      [19.1, 0.15, 3.9],
      [20.7, 0.15, 0.5],
      [19.6, 0.15, -5.3],
      [17.8, 0.15, -9.6],
    ],
    1.25,
  )
  ribbon(
    'bridge-approach',
    [
      [13, 0.15, -11.2],
      [16, 0.15, -10],
      [18, 0.15, -10],
      [21, 0.15, -10],
      [24.5, 0.15, -10],
      [27, 0.15, -11.3],
    ],
    1.5,
  )
  ribbon(
    'north-neighborhood-walk',
    [
      [-26, 0.15, -12],
      [-20, 0.15, -11.4],
      [-12, 0.15, -11.6],
      [-4, 0.15, -11.3],
      [5, 0.15, -11.6],
      [12, 0.15, -11.2],
    ],
    1.45,
  )
  ribbon(
    'service-access',
    [
      [-20, 0.15, 5.9],
      [-19.6, 0.15, 1],
      [-22.6, 0.15, -5],
      [-24, 0.15, -9],
      [-23, 0.15, -11.5],
    ],
    2.1,
  )

  function bench(parent: Object3D, x: number, z: number, heading = 0) {
    const value = group('park-bench', parent, x, 0.14, z)
    value.rotation.y = heading
    for (const dx of [-0.67, 0.67]) {
      bar(value, s.graphite, [dx, 0.26, 0], [0.065, 0.5, 0.5])
      bar(value, s.graphite, [dx, 0.62, -0.25], [0.045, 0.67, 0.045])
    }
    for (let i = 0; i < 4; i++) bar(value, s.bark, [0, 0.51, -0.22 + i * 0.14], [1.8, 0.07, 0.11])
    for (let i = 0; i < 3; i++) bar(value, s.bark, [0, 0.75 + i * 0.13, -0.26], [1.8, 0.09, 0.05])
  }
  function wildTree(parent: Object3D, x: number, z: number, height: number, slender = false) {
    const value = group(slender ? 'riverside-poplar' : 'meadow-tree', parent, x, 0.12, z)
    detail(value, cylinder, s.bark, [0, height * 0.26, 0], [0.085, height * 0.52, 0.085])
    for (const side of [-1, 1])
      detail(
        value,
        cylinder,
        s.bark,
        [side * 0.15, height * 0.43, 0],
        [0.042, height * 0.32, 0.042],
        [0, 0, side * -0.38],
      )
    for (let i = 0; i < 5; i++) {
      const angle = i * 2.4
      detail(
        value,
        sphere,
        i % 2 ? s.leaf : s.leafLight,
        [
          Math.cos(angle) * (slender ? 0.18 : 0.48),
          height * 0.67 + (i % 3) * height * 0.09,
          Math.sin(angle) * (slender ? 0.19 : 0.42),
        ],
        [height * (slender ? 0.12 : 0.23), height * 0.22, height * (slender ? 0.13 : 0.22)],
      )
    }
    detail(value, sphere, grove, [0, -0.01, 0], [0.9, 0.045, 0.8])
  }
  function gardenBed(parent: Object3D, x: number, z: number, length: number) {
    bar(parent, s.bark, [x, 0.23, z], [length, 0.22, 0.9])
    bar(parent, s.soil, [x, 0.35, z], [length - 0.13, 0.035, 0.76])
    for (let i = 0; i < Math.floor(length / 0.3); i++)
      for (const dz of [-0.2, 0.2]) {
        detail(
          parent,
          sphere,
          i % 3 ? s.leafLight : s.leaf,
          [x - length / 2 + 0.25 + i * 0.3, 0.46, z + dz],
          [0.14, 0.14, 0.13],
        )
        if (i % 4 === 0)
          detail(
            parent,
            sphere,
            bloom,
            [x - length / 2 + 0.25 + i * 0.3, 0.58, z + dz],
            [0.07, 0.065, 0.07],
          )
      }
  }

  const homes = district('row-homes')
  for (let i = 0; i < 5; i++) {
    const x = -21.5 + i * 4.5
    const house = group(`terrace-house-${i}`, homes, x, 0.13, -16.1 + (i % 2) * 0.55)
    const wall = i % 2 ? s.wall : s.ivory
    bar(house, s.cement, [0, 0.12, 0], [3.9, 0.24, 4.8])
    bar(house, wall, [0, 1.95, 0], [3.5, 3.6, 3.7])
    bar(house, s.brick, [0, 0.52, 1.89], [3.5, 0.72, 0.1])
    for (const side of [-1, 1])
      bar(
        house,
        i % 2 ? s.red : s.teal,
        [side * 0.95, 4.04, 0],
        [2.08, 0.16, 4.1],
        [0, 0, side * -0.42],
      )
    bar(house, s.graphite, [0, 4.45, 0], [0.13, 0.12, 4.18])
    bar(house, s.brick, [1.05, 4.45, -0.9], [0.4, 1.1, 0.43])
    bar(house, s.cement, [1.05, 5.02, -0.9], [0.52, 0.1, 0.54])
    for (const floor of [1.2, 2.8])
      for (const dx of [-0.92, 0.92]) {
        bar(house, s.teal, [dx, floor, 1.89], [0.98, 1.03, 0.09])
        bar(
          house,
          (i + (floor > 2 ? 1 : 0)) % 3 ? s.glass : s.window,
          [dx, floor, 1.95],
          [0.82, 0.86, 0.04],
        )
        bar(house, s.ivory, [dx, floor, 1.98], [0.04, 0.86, 0.025])
        bar(house, s.cement, [dx, floor - 0.53, 1.98], [1.1, 0.08, 0.2])
      }
    bar(house, s.teal, [0, 0.85, 1.95], [0.65, 1.4, 0.15])
    bar(house, s.brass, [0.21, 0.87, 2.04], [0.035, 0.12, 0.04])
    bar(house, s.teal, [0, 1.7, 2.16], [1.1, 0.1, 0.63])
    bar(house, gravel, [0, 0.04, 3.05], [1.1, 0.06, 2.3])
    gardenBed(house, -1.1, 2.58, 0.85)
    bar(house, s.graphite, [1.42, 0.76, 2.6], [0.04, 1.15, 0.04])
    bar(house, s.teal, [1.42, 1.25, 2.6], [0.28, 0.28, 0.22])
    for (let j = 0; j < 6; j++)
      bar(house, s.ivory, [-1.55 + j * 0.25, 0.45, 3.7], [0.06, 0.6, 0.07])
    for (const y of [0.28, 0.63]) bar(house, s.ivory, [-0.93, y, 3.7], [1.55, 0.05, 0.05])
  }

  const cafe = district('riverside-cafe', 15.3, 0.5)
  bar(cafe, gravel, [0, 0.12, 0.7], [7.4, 0.06, 6.2])
  bar(cafe, s.ivory, [0, 1.35, -0.8], [5.5, 2.45, 3.8])
  bar(cafe, s.brick, [0, 0.42, 1.14], [5.5, 0.55, 0.12])
  bar(cafe, s.teal, [0, 2.66, -0.8], [5.85, 0.2, 4.15])
  for (const x of [-1.85, -0.62, 0.62, 1.85]) {
    bar(cafe, s.teal, [x, 1.52, 1.14], [1.08, 1.66, 0.12])
    bar(cafe, s.window, [x, 1.52, 1.22], [0.91, 1.46, 0.035])
    bar(cafe, s.ivory, [x, 1.52, 1.26], [0.035, 1.46, 0.025])
  }
  bar(cafe, s.bark, [0, 2.36, 1.45], [5.55, 0.1, 0.9], [0.12, 0, 0])
  for (let i = 0; i < 14; i++)
    bar(
      cafe,
      i % 2 ? s.ivory : s.teal,
      [-2.5 + i * 0.385, 2.38, 1.45],
      [0.37, 0.035, 0.93],
      [0.12, 0, 0],
    )
  for (const x of [-1.7, 0, 1.7]) {
    detail(cafe, cylinder, s.graphite, [x, 0.52, 2.65], [0.045, 0.8, 0.045])
    detail(cafe, cylinder, s.bark, [x, 0.94, 2.65], [0.45, 0.07, 0.45])
    for (const dx of [-0.66, 0.66]) {
      bar(cafe, s.teal, [x + dx, 0.54, 2.65], [0.42, 0.08, 0.45])
      bar(cafe, s.teal, [x + dx, 0.84, 2.86], [0.42, 0.53, 0.065])
      for (const dz of [-0.15, 0.15])
        bar(cafe, s.graphite, [x + dx, 0.31, 2.65 + dz], [0.3, 0.48, 0.035])
    }
    detail(cafe, cylinder, s.ivory, [x, 1.04, 2.65], [0.07, 0.13, 0.07])
  }
  gardenBed(cafe, -3.18, 0.2, 0.8)
  gardenBed(cafe, 3.18, 0.2, 0.8)
  const cafeGuest = person('cafe-neighbor', cafe, -2.7, 2.7, s.brick)
  cafeGuest.position.y = -0.015
  cafeGuest.rotation.y = 1.2

  const greenhouse = district('community-greenhouse', 9.5, -17)
  bar(greenhouse, gravel, [0, 0.12, 0], [9, 0.05, 8])
  bar(greenhouse, s.brick, [0, 0.4, 0], [5.8, 0.55, 4.3])
  bar(greenhouse, s.glass, [0, 1.48, 0], [5.65, 1.65, 4.1])
  for (const side of [-1, 1])
    bar(greenhouse, s.window, [0, 2.65, side * 1.1], [5.9, 0.07, 2.55], [side * 0.43, 0, 0])
  for (let x = -2.8; x <= 2.9; x += 0.7) {
    for (const side of [-1, 1]) {
      bar(greenhouse, s.ivory, [x, 1.51, side * 2.1], [0.045, 1.83, 0.06])
      bar(greenhouse, s.ivory, [x, 2.65, side * 1.1], [0.05, 0.09, 2.55], [side * 0.43, 0, 0])
    }
  }
  for (const z of [-2.12, 0, 2.12])
    bar(greenhouse, s.ivory, [0, z === 0 ? 3.17 : 2.12, z], [5.9, 0.065, 0.065])
  bar(greenhouse, s.teal, [0, 1.13, 2.15], [0.94, 1.62, 0.1])
  bar(greenhouse, s.window, [0, 1.23, 2.22], [0.78, 1.3, 0.03])
  for (const z of [-2.95, 3.0]) for (const x of [-2.55, 1.8]) gardenBed(greenhouse, x, z, 2.5)
  for (const x of [-4, 3.8]) {
    detail(greenhouse, cylinder, s.teal, [x, 0.65, -1], [0.45, 1.0, 0.45])
    detail(greenhouse, cylinder, s.graphite, [x, 1.18, -1], [0.49, 0.08, 0.49])
  }
  bar(greenhouse, gravel, [0, 0.14, 4.25], [1.1, 0.04, 1.5])
  person('community-gardener', greenhouse, 3.4, 1.4, s.ochre).position.y = -0.02

  const service = district('service-garden', -19, -3.4)
  bar(service, gravel, [0, 0.12, 0.1], [7, 0.04, 6.2])
  bar(service, s.wall, [0, 1.22, -0.7], [4.8, 2.2, 3.6])
  bar(service, s.teal, [0, 2.47, -0.7], [5.25, 0.15, 4.1], [0.08, 0, 0])
  bar(service, s.teal, [-0.8, 1.06, 1.14], [1.4, 1.78, 0.1])
  for (let i = 0; i < 9; i++)
    bar(service, s.steel, [-0.8, 0.3 + i * 0.17, 1.2], [1.25, 0.035, 0.025])
  bar(service, s.window, [1.25, 1.47, 1.15], [1.05, 0.78, 0.08])
  for (const x of [-2.1, 1.8]) {
    bar(service, s.graphite, [x, 0.63, 2.4], [0.62, 0.95, 0.62])
    bar(service, x < 0 ? s.teal : s.ochre, [x, 1.14, 2.4], [0.7, 0.12, 0.7])
  }
  for (let i = 0; i < 6; i++) bar(service, s.bark, [-2.7, 0.32 + i * 0.15, -0.5], [0.5, 0.12, 1.5])
  gardenBed(service, 0, 2.65, 2.3)

  const park = district('meadow-park')
  patch(
    park,
    'garden-lawn',
    [
      [-8, 15],
      [-2, 14.3],
      [6, 15.3],
      [11.8, 17],
      [11.5, 19.1],
      [4.5, 20.6],
      [-4.5, 19.6],
      [-9, 17.5],
    ],
    grass,
    0.125,
  )
  // An open timber pergola, chess terrace and planted rain garden give the park
  // specific destinations; the central lawn deliberately keeps its breathing room.
  const pergola = group('park-pergola', park, -17.8, 0.13, 16.8)
  bar(pergola, gravel, [0, 0, 0], [6.2, 0.08, 5.5])
  for (const x of [-2.3, 2.3])
    for (const z of [-1.8, 1.8]) bar(pergola, s.bark, [x, 1.45, z], [0.14, 2.9, 0.14])
  for (const x of [-2.3, 2.3]) bar(pergola, s.bark, [x, 2.88, 0], [0.17, 0.18, 4.3])
  for (let i = 0; i < 12; i++) bar(pergola, s.bark, [0, 3.0, -2.1 + i * 0.38], [5.2, 0.14, 0.12])
  for (const x of [-2.2, 2.2])
    for (let i = 0; i < 7; i++)
      detail(pergola, sphere, s.leaf, [x, 2.9, -1.8 + i * 0.58], [0.49, 0.25, 0.4])
  bench(pergola, 0, -1.65)
  bench(park, -6.5, 15.2, Math.PI)
  bench(park, 5, 23, 0)
  bench(park, 15.8, 18, -Math.PI / 2)
  bench(park, -10.8, 20.2, -0.5)
  gardenBed(park, -18.2, 20.1, 4.6)
  gardenBed(park, -18.2, 12.9, 4.6)
  ribbon(
    'pergola-walk',
    [
      [-17.8, 0.15, 14],
      [-16.6, 0.15, 12.8],
      [-14, 0.15, 13.5],
    ],
    1.4,
  )
  const chess = group('chess-terrace', park, 21, 0.13, 15.2)
  bar(chess, gravel, [0, 0, 0], [5.5, 0.04, 4.4])
  for (const x of [-1.3, 1.3]) {
    detail(chess, cylinder, s.cement, [x, 0.52, 0], [0.13, 0.85, 0.13])
    bar(chess, s.ivory, [x, 0.97, 0], [0.8, 0.1, 0.8])
    for (let a = 0; a < 6; a++)
      for (let b = 0; b < 6; b++)
        if ((a + b) % 2)
          bar(chess, s.teal, [x - 0.31 + a * 0.12, 1.026, -0.31 + b * 0.12], [0.12, 0.006, 0.12])
    for (const z of [-0.95, 0.95]) detail(chess, cylinder, s.bark, [x, 0.43, z], [0.27, 0.6, 0.27])
  }
  ribbon(
    'chess-terrace-walk',
    [
      [14, 0.15, 16.5],
      [17.3, 0.15, 16.2],
      [20, 0.15, 15.2],
    ],
    1.3,
  )
  for (const [x, z, h, slender] of [
    [-25, 16, 4.6, false],
    [-23, 19, 3.4, false],
    [-23, 12.8, 3.7, false],
    [-14, 22.2, 4.0, false],
    [-9, 23, 3.2, false],
    [-4, 16, 3.2, false],
    [0.5, 18.7, 4.2, false],
    [7.5, 17.9, 3.4, false],
    [20, 21.5, 4.2, false],
    [24.2, 19, 4.7, true],
    [-27, -6, 4.9, false],
    [-25.5, 0, 3.7, false],
    [-24.6, -12.5, 4.0, false],
    [-27, -17.7, 5.1, false],
    [-23, -21, 3.3, false],
    [-15.5, -22, 4.3, false],
    [-8, -22, 3.9, false],
    [-0.5, -20.6, 3.2, false],
    [17, -20.3, 4.7, true],
    [17.3, -16.5, 3.9, true],
    [15.5, -13.9, 3.6, false],
    [25, -17.5, 4.6, true],
    [27.4, -14, 3.8, true],
    [28.5, -6, 4.4, true],
    [25.6, -3.6, 3.5, true],
    [27.5, 3.3, 4.4, false],
    [-15.4, 1.8, 3.0, false],
    [-16.7, -8, 3.5, false],
    [-1.2, -12.5, 2.6, false],
  ] as const)
    wildTree(park, x, z, h, slender)
  // Low clustered grasses/pollen heads make the broad apron inhabited without
  // turning the whole site into a regular grid of tree planters.
  for (const [x, z] of [
    [-29, 6],
    [-26, 22],
    [-20, 23],
    [-3, 23.4],
    [11, 23],
    [24, 22],
    [28, 15],
    [29, -20],
    [-19, -23],
    [4, -22],
    [18, -23],
    [28, -3],
  ] as const) {
    for (let i = 0; i < 9; i++) {
      const angle = i * 2.4
      const dx = x + Math.cos(angle) * (0.3 + i * 0.11),
        dz = z + Math.sin(angle) * (0.25 + i * 0.1)
      detail(
        park,
        sphere,
        i % 3 ? grove : reed,
        [dx, 0.27 + (i % 3) * 0.04, dz],
        [0.24, 0.18 + (i % 3) * 0.07, 0.23],
      )
      if (i % 3 === 0)
        detail(park, cylinder, bloom, [dx, 0.52, dz], [0.018, 0.44, 0.018], [0, 0, 0.15])
    }
  }

  const canal = district('canal-river')
  const riverPoints: [number, number][] = [
    [19.6, -24.3],
    [18.8, -20],
    [18.5, -16],
    [18.8, -12],
    [19.2, -9],
    [19.9, -6],
    [21, -3],
    [22.5, -0.5],
    [25, 1.6],
    [28, 3.5],
    [31.3, 4.3],
    [31.4, 0.1],
    [29.4, -0.7],
    [27, -2.3],
    [25.1, -4.3],
    [23.5, -7.2],
    [22.7, -10],
    [22.1, -13],
    [21.9, -16.5],
    [22.3, -20.2],
    [23.3, -24.3],
  ]
  patch(
    canal,
    'soft-riverbanks',
    riverPoints.map(([x, z], i) => [x + (i < 11 ? -0.32 : 0.32), z]),
    gravel,
    0.121,
  )
  patch(canal, 'canal-water', riverPoints, water, 0.128)
  for (const [x, z, l] of [
    [20.7, -21, 1.1],
    [20.2, -17, 0.7],
    [20.3, -14, 1.4],
    [21.2, -8, 1.1],
    [23, -4.1, 1],
    [26.3, 0.1, 1.2],
    [29.4, 2.1, 0.7],
  ] as const) {
    for (let i = 0; i < 3; i++)
      bar(canal, waterGlint, [x + i * 0.23, 0.134, z + i * 0.25], [l - i * 0.14, 0.008, 0.025])
  }
  for (const [x, z] of [
    [18.3, -22],
    [18, -18],
    [18.2, -13.6],
    [19.1, -7.2],
    [20, -4.4],
    [23.3, 1],
    [26, 3.1],
    [23.4, -16],
    [24.5, -8],
  ] as const) {
    for (let i = 0; i < 7; i++) {
      const dx = Math.cos(i * 2.4) * 0.3,
        dz = Math.sin(i * 2.4) * 0.3
      detail(
        canal,
        cylinder,
        reed,
        [x + dx, 0.43 + (i % 3) * 0.1, z + dz],
        [0.024, 0.65 + (i % 3) * 0.19, 0.024],
        [0, 0, (i - 3) * 0.07],
      )
      if (i % 2 === 0)
        detail(
          canal,
          cylinder,
          s.bark,
          [x + dx, 0.78 + (i % 3) * 0.18, z + dz],
          [0.047, 0.18, 0.047],
        )
    }
  }
  const bridge = district('footbridge', 21, -10)
  bar(bridge, s.bark, [0, 0.27, 0], [7.0, 0.23, 1.9])
  for (let i = 0; i < 35; i++) bar(bridge, s.ivory, [-3.4 + i * 0.2, 0.394, 0], [0.16, 0.045, 1.78])
  for (const z of [-0.92, 0.92]) {
    for (let i = 0; i < 8; i++)
      bar(bridge, s.teal, [-3.35 + i * 0.96, 0.83, z], [0.065, 0.92, 0.065])
    for (const y of [0.68, 1.27]) bar(bridge, s.bark, [0, y, z], [6.85, 0.065, 0.07])
  }
  for (const x of [-3.95, 3.95])
    bar(bridge, gravel, [x, 0.24, 0], [1.0, 0.25, 1.9], [0, 0, x < 0 ? 0.2 : -0.2])
  bench(canal, 17.4, -5.9, -0.25)

  // Fixed outer/inner tracks leave room to pass within the 1.45m ribbon.
  const walker = person('park-walker', root, 0, 0, s.brick, true)
  travel(walker, new PromenadeLane(parkLoop, -0.34), 110, 0.19, true, false, Math.PI / 2, -0.165)
  const cyclist = group('park-cyclist')
  // Bicycle axes face +X, matching the sampled tangent, with a recognisable
  // diamond frame, rims, saddle, handlebars and a forward leaning rider.
  for (const x of [-0.62, 0.62]) {
    const wheel = group('bicycle-wheel', cyclist, x, 0.43, 0)
    hoop(wheel, s.tire, [0, 0, 0], 0.34).name = 'bicycle-tyre'
    hoop(wheel, s.steel, [0, 0, 0.002], 0.29)
    for (let i = 0; i < 6; i++)
      bar(wheel, s.steel, [0, 0, 0], [0.57, 0.014, 0.014], [0, 0, (i * Math.PI) / 6])
    kit.wheels.push(wheel)
  }
  for (const [a, b] of [
    [
      [-0.62, 0.43, 0],
      [-0.12, 0.5, 0],
    ],
    [
      [-0.62, 0.43, 0],
      [-0.28, 0.98, 0],
    ],
    [
      [-0.28, 0.98, 0],
      [-0.12, 0.5, 0],
    ],
    [
      [-0.28, 0.98, 0],
      [0.42, 1.0, 0],
    ],
    [
      [-0.12, 0.5, 0],
      [0.42, 1.0, 0],
    ],
    [
      [0.42, 1, 0],
      [0.62, 0.43, 0],
    ],
  ] as [Point, Point][])
    rod(cyclist, s.teal, a, b, 0.026)
  bar(cyclist, s.graphite, [-0.31, 1.08, 0], [0.31, 0.075, 0.17])
  rod(cyclist, s.steel, [0.42, 1, 0], [0.48, 1.24, 0], 0.022)
  bar(cyclist, s.graphite, [0.48, 1.24, 0], [0.07, 0.04, 0.44])
  bar(cyclist, s.ochre, [-0.18, 1.35, 0], [0.31, 0.52, 0.28], [0, 0, -0.34])
  detail(cyclist, sphere, s.brick, [0.02, 1.73, 0], [0.13, 0.15, 0.13])
  detail(cyclist, sphere, s.ivory, [0.01, 1.84, 0], [0.17, 0.095, 0.15])
  for (const side of [-1, 1]) {
    rod(cyclist, s.graphite, [-0.3, 1.13, side * 0.13], [0.07, 0.79, side * 0.18], 0.06)
    rod(cyclist, s.graphite, [0.07, 0.79, side * 0.18], [-0.15, 0.53, side * 0.16], 0.048)
    rod(cyclist, s.ochre, [-0.03, 1.5, side * 0.18], [0.23, 1.25, side * 0.2], 0.047)
    rod(cyclist, s.brick, [0.23, 1.25, side * 0.2], [0.48, 1.24, side * 0.2], 0.035)
  }
  travel(cyclist, new PromenadeLane(parkLoop, 0.34), 82, 0.62, true, false, 0, -0.068)
  for (let i = 0; i < 3; i++) {
    const bird = group(`canal-bird-${i}`)
    detail(bird, sphere, s.ivory, [0, 0, 0], [0.17, 0.075, 0.07])
    detail(bird, sphere, s.graphite, [0.14, 0.02, 0], [0.065, 0.063, 0.055])
    for (const side of [-1, 1]) {
      const wing = group('bird-wing', bird, 0, 0, side * 0.035)
      bar(wing, s.ivory, [-0.045, 0, side * 0.24], [0.2, 0.035, 0.48], [0, side * 0.22, 0])
      kit.wings.push(wing)
    }
    travel(
      bird,
      curve(
        [
          [16.5, 5.7 + i * 0.35, -13],
          [20, 6 + i * 0.35, -16],
          [24, 5.5 + i * 0.35, -11],
          [23, 5.2 + i * 0.35, -5],
          [18, 5.7 + i * 0.35, -7],
        ],
        true,
      ),
      65 + i * 8,
      i / 3,
      true,
    )
  }
  return { vehiclePath }
}
