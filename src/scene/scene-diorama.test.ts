import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  Box3,
  BufferGeometry,
  CanvasTexture,
  InstancedMesh,
  Material,
  Matrix4,
  Line3,
  Mesh,
  MeshPhysicalMaterial,
  Object3D,
  PointLight,
  Raycaster,
  ShaderMaterial,
  Texture,
  TubeGeometry,
  Vector3,
} from 'three'
import { createHeatingDiorama } from './scene-diorama'
import type { HeatingDiorama } from './scene-diorama'

const models: HeatingDiorama[] = []
let drawings: { text: string[]; lines: number; fills: number }[]

function create() {
  const model = createHeatingDiorama()
  models.push(model)
  return model
}
function resources(root: Object3D) {
  const geometries = new Set<BufferGeometry>()
  const materials = new Set<Material>()
  const textures = new Set<Texture>()
  const instances = new Set<InstancedMesh>()
  const lights: PointLight[] = []
  let meshes = 0
  let details = 0
  root.traverse((object) => {
    if (object instanceof PointLight) lights.push(object)
    if (!(object instanceof Mesh)) return
    meshes++
    if (object instanceof InstancedMesh) {
      instances.add(object)
      details += object.count
    }
    geometries.add(object.geometry)
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material)
      for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value)
    }
  })
  return { geometries, materials, textures, instances, lights, meshes, details }
}
function pose(root: Object3D) {
  const result: number[] = []
  root.traverse((object) => {
    result.push(
      ...object.position.toArray(),
      ...object.quaternion.toArray(),
      ...object.scale.toArray(),
    )
    if (object instanceof Mesh && !Array.isArray(object.material))
      result.push(object.material.opacity)
  })
  return result
}

function meshInstances(root: Object3D) {
  const result: { mesh: Mesh; bounds: Box3 }[] = []
  root.updateMatrixWorld(true)
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return
    if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
    for (let i = 0; i < (object instanceof InstancedMesh ? object.count : 1); i++) {
      const matrix = new Matrix4()
      if (object instanceof InstancedMesh) {
        object.getMatrixAt(i, matrix)
        matrix.premultiply(object.matrixWorld)
      } else matrix.copy(object.matrixWorld)
      result.push({
        mesh: object,
        bounds: object.geometry.boundingBox!.clone().applyMatrix4(matrix),
      })
    }
  })
  return result
}

beforeEach(() => {
  drawings = []
  // jsdom has no raster canvas. Keep the real CanvasTexture/Three objects and
  // exercise every drawing command, replacing only the browser's 2D boundary.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    const drawing = { text: [] as string[], lines: 0, fills: 0 }
    drawings.push(drawing)
    return {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: '',
      fillRect: () => drawing.fills++,
      fillText: (text: string) => drawing.text.push(text),
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => drawing.lines++,
      stroke: () => {},
    } as unknown as CanvasRenderingContext2D
  })
})
afterEach(() => {
  models.splice(0).forEach((model) => model.dispose())
  vi.restoreAllMocks()
})

describe('heating station architectural miniature', () => {
  it('builds a dense bevelled cutaway with shared details inside the camera contract', () => {
    const { root } = create()
    const counts = resources(root)
    expect(root.getObjectByName('plate-heat-exchanger')).toBeDefined()
    expect(root.getObjectByName('pump-group-0')).toBeDefined()
    expect(root.getObjectByName('pump-group-1')).toBeDefined()
    expect(root.getObjectByName('service-stairs')).toBeDefined()
    expect(root.getObjectByName('wall-switchboard')).toBeDefined()
    expect(root.getObjectByName('apartment-0')).toBeDefined()
    expect(root.getObjectByName('apartment-1')).toBeDefined()
    expect(counts.details).toBeGreaterThan(2400)
    expect(counts.meshes).toBeLessThan(430)
    expect(counts.geometries.size).toBeLessThan(180)
    expect([...counts.geometries].some((geometry) => geometry.type === 'RoundedBoxGeometry')).toBe(
      true,
    )
    expect(counts.materials.size).toBeGreaterThan(20)
    expect(counts.textures.size).toBe(6)
    expect([...counts.textures].filter((texture) => texture instanceof CanvasTexture)).toHaveLength(
      4,
    )
    expect(drawings.flatMap((drawing) => drawing.text)).toContain('HEAT EXCHANGE / 01')
    expect(drawings.some((drawing) => drawing.lines === 25)).toBe(true)
    const bounds = new Box3().setFromObject(root)
    expect(bounds.min.x).toBeGreaterThanOrEqual(-32)
    expect(bounds.max.x).toBeLessThanOrEqual(32)
    expect(bounds.min.z).toBeGreaterThanOrEqual(-26)
    expect(bounds.max.z).toBeLessThanOrEqual(26)
    expect(bounds.max.y).toBeLessThanOrEqual(10)
    expect(bounds.max.y).toBeGreaterThan(9)
  })

  it('expands occupied districts beyond the old island without scaling the heating equipment', () => {
    const { root } = create()
    const station = root.getObjectByName('heating-station')!
    expect(station.position.toArray()).toEqual([-5, 0.18, -0.1])
    expect(station.scale.toArray()).toEqual([1, 1, 1])
    expect(root.getObjectByName('plate-heat-exchanger')!.scale.toArray()).toEqual([1, 1, 1])
    const exchanger = new Box3().setFromObject(root.getObjectByName('plate-heat-exchanger')!)
    expect(exchanger.getSize(new Vector3()).x).toBeCloseTo(3.7, 1)
    expect(root.getObjectByName('apartment-0')!.position.toArray()).toEqual([1.3, 0.18, -6.6])
    expect(root.getObjectByName('apartment-1')!.position.toArray()).toEqual([8.35, 0.18, -3.2])
    for (const name of [
      'row-homes',
      'riverside-cafe',
      'community-greenhouse',
      'service-garden',
      'meadow-park',
      'canal-river',
      'footbridge',
    ]) {
      const district = root.getObjectByName(name)
      expect(district, name).toBeDefined()
      const bounds = new Box3().setFromObject(district!)
      expect(bounds.isEmpty(), `${name} still owns visible geometry after batching`).toBe(false)
      expect(
        Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x)) > 16 ||
          Math.max(Math.abs(bounds.min.z), Math.abs(bounds.max.z)) > 12,
        name,
      ).toBe(true)
    }
    const bounds = new Box3().setFromObject(root)
    expect(bounds.min.x).toBeLessThan(-28)
    expect(bounds.max.x).toBeGreaterThan(28)
    expect(bounds.min.z).toBeLessThan(-22)
    expect(bounds.max.z).toBeGreaterThan(22)
    expect(root.getObjectByName('diorama-plinth')).toBeUndefined()
    expect(root.getObjectByName('perimeter-road')).toBeUndefined()
    expect(resources(root).lights).toHaveLength(5)
  })

  it('keeps the complete van footprint on the through street and clear of buildings and water', () => {
    const model = create()
    const road = model.root.getObjectByName('neighborhood-street')!
    const obstacles = [
      'row-homes',
      'riverside-cafe',
      'community-greenhouse',
      'service-garden',
      'canal-river',
      'heating-station',
      'apartment-0',
      'apartment-1',
    ].map((name) => model.root.getObjectByName(name)!)
    expect(road).toBeDefined()
    model.root.updateMatrixWorld(true)
    const foliage: Box3[] = []
    model.root.traverse((object) => {
      if (
        !(object instanceof Mesh) ||
        object.geometry.type !== 'SphereGeometry' ||
        !(object.material instanceof MeshPhysicalMaterial)
      )
        return
      if (!['547965', '82936b'].includes(object.material.color.getHexString())) return
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
      const matrix = new Matrix4()
      for (let i = 0; i < (object instanceof InstancedMesh ? object.count : 1); i++) {
        if (object instanceof InstancedMesh) {
          object.getMatrixAt(i, matrix)
          matrix.premultiply(object.matrixWorld)
        } else matrix.copy(object.matrixWorld)
        foliage.push(object.geometry.boundingBox!.clone().applyMatrix4(matrix))
      }
    })
    expect(foliage.length).toBeGreaterThan(150)
    const down = new Vector3(0, -1, 0)
    const ray = new Raycaster()
    for (let step = 0; step <= 96; step++) {
      model.update(step * 1.25)
      model.root.updateMatrixWorld(true)
      const van = model.root.getObjectByName('utility-van')!
      const bounds = new Box3().setFromObject(van)
      for (const x of [bounds.min.x, bounds.max.x])
        for (const z of [bounds.min.z, bounds.max.z]) {
          ray.set(new Vector3(x, 4, z), down)
          expect(
            ray.intersectObject(road, true).length,
            `road under van at ${step}`,
          ).toBeGreaterThan(0)
        }
      for (const obstacle of obstacles)
        expect(
          bounds.intersectsBox(new Box3().setFromObject(obstacle)),
          `${obstacle.name} at ${step}`,
        ).toBe(false)
      // Inspect real consolidated foliage instances, including the original
      // courtyard trees; their empty semantic group roots alone prove nothing.
      for (const crown of foliage)
        expect(bounds.intersectsBox(crown), `foliage at ${step}`).toBe(false)
    }
  })

  it('walks and cycles on real park paths and bridges, with quiet deterministic birds', () => {
    const model = create()
    const paths = model.root.getObjectByName('park-paths')!
    const bridge = model.root.getObjectByName('footbridge')!
    expect(paths).toBeDefined()
    expect(bridge).toBeDefined()
    const actors = ['park-walker', 'park-cyclist', 'canal-bird-0', 'canal-bird-1']
    const initial = actors.map((name) => model.root.getObjectByName(name)!.position.clone())
    const ray = new Raycaster()
    for (const time of [1, 12, 25, 48, 75, 99]) {
      model.update(time)
      model.root.updateMatrixWorld(true)
      for (const name of actors.slice(0, 2)) {
        const actor = model.root.getObjectByName(name)!
        ray.set(actor.position.clone().add(new Vector3(0, 2, 0)), new Vector3(0, -1, 0))
        expect(ray.intersectObjects([paths, bridge], true).length, name).toBeGreaterThan(0)
      }
    }
    actors.forEach((name, i) =>
      expect(
        model.root.getObjectByName(name)!.position.distanceTo(initial[i]),
        name,
      ).toBeGreaterThan(0.1),
    )
    model.update(21.5)
    const expected = pose(model.root)
    model.update(80)
    model.update(21.5)
    expect(pose(model.root)).toEqual(expected)
    const owned = resources(model.root)
    model.update(21.5)
    expect(pose(model.root)).toEqual(expected)
    expect(resources(model.root).geometries).toEqual(owned.geometries)
  })

  it('keeps natural ground flat and new people and bicycle tyres in contact with the paths', () => {
    const model = create()
    model.root.updateMatrixWorld(true)
    const terrain = model.root.getObjectByName('natural-terrain')!
    const paths = model.root.getObjectByName('park-paths')!
    const ray = new Raycaster(new Vector3(-2, 3, 13), new Vector3(0, -1, 0))
    expect(ray.intersectObject(terrain, true)[0].point.y).toBeCloseTo(0.1, 3)
    // The utility apron must remain above grass instead of disappearing under it.
    ray.set(new Vector3(-3, 3, 5.15), new Vector3(0, -1, 0))
    const hits = ray.intersectObject(model.root, true)
    expect((hits[0].object as Mesh).material).not.toBe(
      (model.root.getObjectByName('ground-apron') as Mesh).material,
    )
    expect(hits[0].point.y).toBeCloseTo(0.12, 4)
    const groundBounds = new Box3().setFromObject(terrain)
    expect(groundBounds.min.y).toBeGreaterThanOrEqual(0.075)
    for (const time of [0, 8, 31, 66, 105]) {
      model.update(time)
      model.root.updateMatrixWorld(true)
      for (const name of ['park-walker', 'park-cyclist']) {
        const actor = model.root.getObjectByName(name)!
        // Instanced spokes have a conservative square bounding box; the tyre
        // vertex surface is the actual contact boundary, even while rotating.
        const contact = name === 'park-cyclist' ? actor.getObjectByName('bicycle-tyre')! : actor
        const bottom = new Box3().setFromObject(contact, true).min.y
        ray.set(actor.position.clone().setY(3), new Vector3(0, -1, 0))
        const ground = ray.intersectObject(paths, true)[0]
        expect(ground, name).toBeDefined()
        // Walking articulation lifts/lowers the shoe corners by a few cm;
        // the old elevated actor origins left a clearly visible 18–30cm gap.
        expect(Math.abs(bottom - ground.point.y), name).toBeLessThan(
          name === 'park-walker' ? 0.035 : 0.006,
        )
      }
    }
  })

  it('releases landscape resources if a ground mesh fails partway through construction', () => {
    const geometryDispose = vi.spyOn(BufferGeometry.prototype, 'dispose')
    const materialDispose = vi.spyOn(Material.prototype, 'dispose')
    const textureDispose = vi.spyOn(Texture.prototype, 'dispose')
    const normals = BufferGeometry.prototype.computeVertexNormals
    // ShapeGeometry supplies normals in its constructor; the first ribbon's
    // own geometry uses this boundary after it has entered the resource owner.
    vi.spyOn(BufferGeometry.prototype, 'computeVertexNormals').mockImplementation(function (
      this: BufferGeometry,
    ) {
      if (this.type === 'BufferGeometry') throw new Error('landscape construction failed')
      return normals.call(this)
    })
    expect(() => createHeatingDiorama()).toThrow('landscape construction failed')
    expect(geometryDispose.mock.calls.length).toBeGreaterThan(40)
    expect(materialDispose.mock.calls.length).toBeGreaterThan(30)
    expect(textureDispose).toHaveBeenCalledTimes(6)
    for (const spy of [geometryDispose, materialDispose, textureDispose])
      expect(new Set(spy.mock.contexts).size).toBe(spy.mock.calls.length)
  })

  it('animates linked machinery and neighborhood actors', () => {
    const model = create()
    const names = ['utility-van', 'steam-0', 'patrol-figure']
    const initial = names.map((name) => model.root.getObjectByName(name)!.position.clone())
    model.update(1)
    names.forEach((name, index) =>
      expect(
        model.root.getObjectByName(name)!.position.distanceTo(initial[index]),
        name,
      ).toBeGreaterThan(0.05),
    )
    expect(model.root.getObjectByName('pump-rotor')!.rotation.z).toBeCloseTo(1.6)
    expect(model.root.getObjectByName('roof-fan')!.rotation.y).toBeCloseTo(1.15)
    expect(model.root.getObjectByName('gauge-needle')!.rotation.z).not.toBe(-0.5)
    expect(
      model.root.getObjectByName('patrol-figure')!.getObjectByName('walking-leg')!.rotation.x,
    ).not.toBe(0)
    const machine = model.root.getObjectByName('linked-dosing-machine')!
    expect(machine.children.some((child) => child.position.y > 1.5)).toBe(true)
  })

  it('replaces yellow signal balls with directed packet strokes and synchronized gateway receipts', () => {
    const model = create()
    model.root.updateMatrixWorld(true)
    expect(model.root.getObjectByName('collection-signal-0')).toBeUndefined()
    for (const i of [0, 1]) {
      const link = model.root.getObjectByName(`meter-signal-path-${i}`) as Mesh<
        TubeGeometry,
        ShaderMaterial
      >
      expect(link.material).toBeInstanceOf(ShaderMaterial)
      expect(link.material.transparent).toBe(true)
      expect(link.material.depthWrite).toBe(false)
      expect(link.castShadow).toBe(false)
      const path = link.geometry.parameters.path
      const source = model.root
        .getObjectByName(`building-${i}-data-port`)!
        .getWorldPosition(new Vector3())
      const target = model.root
        .getObjectByName('gateway-data-port')!
        .getWorldPosition(new Vector3())
      expect(path.getPointAt(0).distanceTo(source)).toBeLessThan(0.00001)
      expect(path.getPointAt(1).distanceTo(target)).toBeLessThan(0.00001)
      model.update(0)
      const initial = link.material.uniforms.uHead.value as number
      model.update(1)
      const after = link.material.uniforms.uHead.value as number
      expect(after).toBeGreaterThan(initial)
      const arrival = (path.getLength() - initial) / (after - initial)
      const receipt = model.root.getObjectByName(`gateway-receipt-${i}`) as Mesh
      model.update(arrival + 0.2)
      expect((receipt.material as Material).opacity).toBeGreaterThan(0.02)
      model.update(arrival + 1.3)
      expect((receipt.material as Material).opacity).toBe(0)
      model.update(1)
      expect(link.material.uniforms.uHead.value).toBe(after)
      const ringPose = pose(receipt)
      model.update(1)
      expect(pose(receipt)).toEqual(ringPose)
    }
  })

  it('is an absolute elapsed-time function, including rewind, equal-time pause and fresh construction', () => {
    const a = create()
    const b = create()
    expect(pose(a.root)).toEqual(pose(b.root))
    a.update(17.25)
    const expected = pose(a.root)
    a.update(900)
    a.update(1)
    a.update(17.25)
    expect(pose(a.root)).toEqual(expected)
    a.update(17.25)
    expect(pose(a.root)).toEqual(expected)
    b.update(17.25)
    expect(pose(b.root)).toEqual(expected)
    const counts = resources(a.root)
    a.update(100)
    expect(resources(a.root).geometries).toEqual(counts.geometries)
    expect(resources(a.root).materials).toEqual(counts.materials)
    expect(resources(a.root).textures).toEqual(counts.textures)
  })

  it('connects both exchanger circuits, parallel pumps and both building meters at the real port faces', () => {
    const model = create()
    model.root.updateMatrixWorld(true)
    function endpoint(name: string, end: 0 | 1) {
      const mesh = model.root.getObjectByName(name) as Mesh<TubeGeometry>
      expect(mesh.geometry).toBeInstanceOf(TubeGeometry)
      return mesh.localToWorld(mesh.geometry.parameters.path.getPointAt(end))
    }
    function port(name: string) {
      return model.root.getObjectByName(name)!.getWorldPosition(new Vector3())
    }
    const connections = [
      ['primary-supply', 1, 'exchanger-primary-inlet'],
      ['primary-return', 0, 'exchanger-primary-outlet'],
      ['station-supply', 0, 'exchanger-secondary-outlet'],
      ['pump-discharge-header', 1, 'exchanger-secondary-inlet'],
      ...[0, 1].flatMap((i) => [
        [`pump-${i}-suction-branch`, 1, `pump-${i}-suction`],
        [`pump-${i}-discharge-branch`, 0, `pump-${i}-discharge`],
        [`building-${i}-supply-branch`, 1, `building-${i}-supply-port`],
        [`building-${i}-return-branch`, 0, `building-${i}-return-port`],
      ]),
    ] as [string, 0 | 1, string][]
    for (const [pipe, end, nozzle] of connections)
      expect(endpoint(pipe, end).distanceTo(port(nozzle)), `${pipe} at ${nozzle}`).toBeLessThan(
        0.00001,
      )
    expect(endpoint('station-supply', 1).distanceTo(endpoint('district-supply', 0))).toBeLessThan(
      0.00001,
    )
    expect(
      endpoint('district-return', 1).distanceTo(endpoint('pump-suction-header', 0)),
    ).toBeLessThan(0.00001)
    // Opposite flows are encoded by ordered centerlines, so no backwards pulse
    // can suggest that the return enters a building or flows out of pump suction.
    expect(endpoint('district-supply', 1).x).toBeGreaterThan(endpoint('district-supply', 0).x)
    expect(endpoint('district-return', 1).x).toBeLessThan(endpoint('district-return', 0).x)
    expect(endpoint('primary-supply', 0).x).toBeLessThan(endpoint('primary-supply', 1).x)
    expect(endpoint('primary-return', 1).x).toBeLessThan(endpoint('primary-return', 0).x)
    for (const i of [0, 1]) {
      const suction = port(`pump-${i}-suction`)
      const discharge = port(`pump-${i}-discharge`)
      expect(discharge.y - suction.y).toBeGreaterThan(0.6)
      expect(discharge.z - suction.z).toBeGreaterThan(0.4)
    }
    function centerlineDistance(name: string, point: Vector3) {
      const pipe = model.root.getObjectByName(name) as Mesh<TubeGeometry>
      const points = pipe.geometry.parameters.path.getSpacedPoints(512)
      const local = pipe.worldToLocal(point.clone())
      const closest = new Vector3()
      let distance = Infinity
      for (let i = 1; i < points.length; i++) {
        new Line3(points[i - 1], points[i]).closestPointToPoint(local, true, closest)
        distance = Math.min(distance, closest.distanceTo(local))
      }
      return distance
    }
    for (const [branch, end, main] of [
      ['building-0-supply-branch', 0, 'district-supply'],
      ['building-0-return-branch', 1, 'district-return'],
      ['building-1-supply-branch', 0, 'district-supply'],
      ['building-1-return-branch', 1, 'district-return'],
      ['pump-0-suction-branch', 0, 'pump-suction-header'],
      ['pump-1-suction-branch', 0, 'pump-suction-header'],
      ['pump-0-discharge-branch', 1, 'pump-discharge-header'],
      ['pump-1-discharge-branch', 1, 'pump-discharge-header'],
      ['expansion-collector', 1, 'pump-suction-header'],
    ] as [string, 0 | 1, string][])
      expect(
        centerlineDistance(main, endpoint(branch, end)),
        `${branch} tees into ${main}`,
      ).toBeLessThan(0.002)
    for (const [name, end, direction] of [
      ['station-supply', 0, [0, 0, 1]],
      ['pump-discharge-header', 1, [0, 0, -1]],
      ['primary-supply', 1, [0, 0, -1]],
      ['primary-return', 0, [0, 0, 1]],
    ] as [string, 0 | 1, [number, number, number]][]) {
      const pipe = model.root.getObjectByName(name) as Mesh<TubeGeometry>
      expect(
        pipe.geometry.parameters.path.getTangentAt(end).dot(new Vector3(...direction)),
      ).toBeGreaterThan(0.999)
    }
  })

  it('shades flow on connected pipe surfaces without extra luminous beads or GPU resources per frame', () => {
    const model = create()
    const counts = resources(model.root)
    expect(model.root.getObjectByName('supply-water-0')).toBeUndefined()
    expect(model.root.getObjectByName('return-water-0')).toBeUndefined()
    const supply = model.root.getObjectByName('district-supply') as Mesh<
      TubeGeometry,
      MeshPhysicalMaterial
    >
    const returning = model.root.getObjectByName('district-return') as Mesh<
      TubeGeometry,
      MeshPhysicalMaterial
    >
    expect(supply.material.name).toBe('supply-surface-flow')
    expect(returning.material.name).toBe('return-surface-flow')
    for (const pipe of [supply, returning]) {
      const uv = pipe.geometry.getAttribute('uv')
      // UV distances are in world units rather than number of route vertices.
      expect(uv.getX(uv.count - 1) - uv.getX(0)).toBeCloseTo(
        pipe.geometry.parameters.path.getLength(),
        4,
      )
      expect(pipe.material.transparent).toBe(false)
    }
    function flowDistance(name: string, end: 0 | 1) {
      const mesh = model.root.getObjectByName(name) as Mesh<TubeGeometry>
      const uv = mesh.geometry.getAttribute('uv')
      return uv.getX(end ? uv.count - 1 : 0)
    }
    for (const [upstream, downstream] of [
      ['station-supply', 'district-supply'],
      ['district-supply', 'building-1-supply-branch'],
      ['building-1-return-branch', 'district-return'],
      ['district-return', 'pump-suction-header'],
    ])
      expect(flowDistance(upstream, 1), `${upstream} → ${downstream}`).toBeCloseTo(
        flowDistance(downstream, 0),
        4,
      )
    model.update(20)
    expect(resources(model.root).geometries).toEqual(counts.geometries)
    expect(resources(model.root).materials).toEqual(counts.materials)
  })

  it('keeps exposed building services above the station slab and gauges clear of discharge flanges', () => {
    const model = create()
    model.root.updateMatrixWorld(true)
    const slab = new Box3().setFromObject(model.root.getObjectByName('station-foundation')!)
    for (const name of ['building-0-supply-branch', 'building-0-return-branch']) {
      const pipe = model.root.getObjectByName(name) as Mesh
      const vertices = pipe.geometry.getAttribute('position')
      const point = new Vector3()
      for (let i = 0; i < vertices.count; i++) {
        point.fromBufferAttribute(vertices, i).applyMatrix4(pipe.matrixWorld)
        expect(slab.containsPoint(point), `${name} is visible above concrete`).toBe(false)
      }
    }
    // Inspect actual consolidated primitive instances, rather than the empty
    // semantic assemblies left behind by batching.
    const primitives: { center: Vector3; bounds: Box3 }[] = []
    const transform = new Matrix4()
    model.root.traverse((object) => {
      if (!(object instanceof Mesh) || object.geometry.type !== 'CylinderGeometry') return
      object.geometry.computeBoundingBox()
      for (let i = 0; i < (object instanceof InstancedMesh ? object.count : 1); i++) {
        if (object instanceof InstancedMesh) {
          object.getMatrixAt(i, transform)
          transform.premultiply(object.matrixWorld)
        } else transform.copy(object.matrixWorld)
        const bounds = object.geometry.boundingBox!.clone().applyMatrix4(transform)
        primitives.push({ center: bounds.getCenter(new Vector3()), bounds })
      }
    })
    for (const i of [0, 1]) {
      const pump = model.root.getObjectByName(`pump-group-${i}`)!
      const gauge = pump.getObjectByName('pressure-gauge')!.getWorldPosition(new Vector3())
      const flange = pump
        .getObjectByName(`pump-${i}-discharge`)!
        .getObjectByName('bolted-flange')!
        .getWorldPosition(new Vector3())
      const gaugeBody = primitives.find((p) => p.center.distanceTo(gauge) < 0.00001)!
      const flangeBody = primitives.find((p) => p.center.distanceTo(flange) < 0.00001)!
      expect(gaugeBody).toBeDefined()
      expect(flangeBody).toBeDefined()
      expect(gaugeBody.bounds.intersectsBox(flangeBody.bounds)).toBe(false)
    }
  })

  it.each(['building-0-supply-branch', 'building-0-return-branch'])(
    'keeps the complete %s tube clear of the low station wall',
    (name) => {
      const model = create()
      const wall = meshInstances(model.root).find(
        ({ bounds }) =>
          bounds.getCenter(new Vector3()).distanceTo(new Vector3(1.9, 0.61, -2.6)) < 0.00001,
      )
      expect(wall, 'actual right section wall survives batching').toBeDefined()
      const pipe = model.root.getObjectByName(name) as Mesh<TubeGeometry>
      expect(pipe.visible).toBe(true)
      const { path, radius } = pipe.geometry.parameters
      // Sampling the centreline plus the full tube radius catches a spool that
      // crosses a thin wall even if its endpoint vertices fall outside it.
      const clearance = Math.min(
        ...path
          .getSpacedPoints(1024)
          .map((point) => wall!.bounds.distanceToPoint(pipe.localToWorld(point))),
      )
      expect(clearance, `${name} clearance from the actual wall`).toBeGreaterThan(radius + 0.005)
    },
  )

  it('keeps the patrol body and swinging limbs clear of the front post for a complete lap', () => {
    const model = create()
    const post = meshInstances(model.root).filter(({ bounds }) => {
      const center = bounds.getCenter(new Vector3())
      return Math.abs(center.x - 1.66) < 0.00001 && Math.abs(center.z - 4.65) < 0.00001
    })
    expect(post, 'actual post and its wider foot').toHaveLength(2)
    const patrol = model.root.getObjectByName('patrol-figure')!
    for (let step = 0; step <= 220; step++) {
      const time = step / 4
      model.update(time)
      model.root.updateMatrixWorld(true)
      const body = new Box3().setFromObject(patrol, true)
      for (const { bounds } of post)
        expect(body.intersectsBox(bounds), `patrol touches the post at ${time}s`).toBe(false)
    }
  })

  it('keeps both patrol shoes on the actual ground throughout the route', () => {
    const model = create()
    // Include the station platform AND the lower outside paving. A test of
    // actor height alone misses the 30cm drop when the old route leaves the slab.
    const ground = [
      ...new Set(
        meshInstances(model.root)
          .filter(({ bounds }) => {
            const size = bounds.getSize(new Vector3())
            return size.x > 10 && size.z > 8 && bounds.max.y < 0.5
          })
          .map(({ mesh }) => mesh),
      ),
    ]
    expect(ground.length).toBeGreaterThan(1)
    const shoes: Mesh[] = []
    model.root.getObjectByName('patrol-figure')!.traverse((object) => {
      if (
        object instanceof Mesh &&
        object.parent?.name === 'walking-leg' &&
        object.position.y < -0.4
      )
        shoes.push(object)
    })
    expect(shoes).toHaveLength(2)
    const ray = new Raycaster()
    for (let step = 0; step <= 110; step++) {
      const time = step / 2
      model.update(time)
      model.root.updateMatrixWorld(true)
      for (const shoe of shoes) {
        const bounds = new Box3().setFromObject(shoe, true)
        ray.set(bounds.getCenter(new Vector3()).setY(2), new Vector3(0, -1, 0))
        const contact = ray.intersectObjects(ground, false)[0]
        expect(contact, `ground below patrol shoe at ${time}s`).toBeDefined()
        expect(
          Math.abs(bounds.min.y - contact.point.y),
          `patrol shoe contact at ${time}s`,
        ).toBeLessThan(0.035)
      }
    }
  })

  it('keeps the technician body clear of the primary return tube', () => {
    const model = create()
    model.root.updateMatrixWorld(true)
    const technician = model.root.getObjectByName('maintenance-technician')!
    const body = new Box3().setFromObject(technician, true)
    expect(technician.visible).toBe(true)
    expect(body.getSize(new Vector3()).y).toBeGreaterThan(0.4)
    const pipe = model.root.getObjectByName('primary-return') as Mesh<TubeGeometry>
    const clearance = Math.min(
      ...pipe.geometry.parameters.path
        .getSpacedPoints(512)
        .map((point) => body.distanceToPoint(pipe.localToWorld(point))),
    )
    expect(clearance).toBeGreaterThan(pipe.geometry.parameters.radius + 0.02)
  })

  it('keeps all four van tyre surfaces in contact with the asphalt for a complete lap', () => {
    const model = create()
    const road = model.root.getObjectByName('neighborhood-street')!
    const asphalt: Mesh[] = []
    road.traverse((object) => {
      if (
        object instanceof Mesh &&
        object.material instanceof MeshPhysicalMaterial &&
        object.material.color.getHexString() === '696e69'
      )
        asphalt.push(object)
    })
    expect(asphalt).toHaveLength(1)
    const tyres: Mesh[] = []
    model.root.getObjectByName('utility-van')!.traverse((object) => {
      if (
        object instanceof Mesh &&
        object.parent?.name === 'vehicle-wheel' &&
        object.material instanceof MeshPhysicalMaterial &&
        object.material.color.getHexString() === '303b3a'
      )
        tyres.push(object)
    })
    expect(tyres).toHaveLength(4)
    const ray = new Raycaster()
    for (let step = 0; step <= 96; step++) {
      const time = step * 1.25
      model.update(time)
      model.root.updateMatrixWorld(true)
      for (const tyre of tyres) {
        const bounds = new Box3().setFromObject(tyre, true)
        ray.set(bounds.getCenter(new Vector3()).setY(2), new Vector3(0, -1, 0))
        // The raised zebra stripes are decorative paint, not the road bed.
        const contact = ray.intersectObjects(asphalt, false)[0]
        expect(contact, `asphalt below tyre at ${time}s`).toBeDefined()
        expect(Math.abs(bounds.min.y - contact.point.y), `tyre contact at ${time}s`).toBeLessThan(
          0.005,
        )
      }
    }
  })

  it('restores the complete daylight palette and local lights without moving the pose', () => {
    const model = create()
    model.update(12.5)
    const initialPose = pose(model.root)
    const owned = resources(model.root)
    expect(owned.lights.every((light) => !light.visible)).toBe(true)
    const surfaces = [...owned.materials].filter(
      (value): value is MeshPhysicalMaterial => value instanceof MeshPhysicalMaterial,
    )
    const day = surfaces.map((value) => [value.color.getHex(), value.emissiveIntensity])
    model.setTheme(true)
    expect(pose(model.root)).toEqual(initialPose)
    expect(surfaces.map((value) => [value.color.getHex(), value.emissiveIntensity])).not.toEqual(
      day,
    )
    expect(owned.lights.every((light) => light.intensity > 0)).toBe(true)
    expect(owned.lights.every((light) => light.visible)).toBe(true)
    const night = surfaces.map((value) => [value.color.getHex(), value.emissiveIntensity])
    model.setTheme(true)
    expect(surfaces.map((value) => [value.color.getHex(), value.emissiveIntensity])).toEqual(night)
    model.setTheme(false)
    expect(surfaces.map((value) => [value.color.getHex(), value.emissiveIntensity])).toEqual(day)
    expect(owned.lights.every((light) => light.intensity === 0)).toBe(true)
    expect(owned.lights.every((light) => !light.visible)).toBe(true)
    expect(pose(model.root)).toEqual(initialPose)
  })

  it('disposes every shared GPU resource, texture, instance buffer and light shadow exactly once', () => {
    const model = create()
    const owned = resources(model.root)
    const values = new Set<{ dispose(): void }>([
      ...owned.geometries,
      ...owned.materials,
      ...owned.textures,
      ...owned.instances,
      ...owned.lights.map((light) => light.shadow),
    ])
    const spies = [...values].map((value) => vi.spyOn(value, 'dispose'))
    const host = new Object3D()
    host.add(model.root)
    model.dispose()
    model.dispose()
    model.update(100)
    model.setTheme(true)
    expect(spies.every((spy) => spy.mock.calls.length === 1)).toBe(true)
    expect(model.root.children).toHaveLength(0)
    expect(model.root.parent).toBeNull()
  })

  it('cleans a fully constructed miniature if final instance upload preparation fails', () => {
    const geometryDispose = vi.spyOn(BufferGeometry.prototype, 'dispose')
    const materialDispose = vi.spyOn(Material.prototype, 'dispose')
    const textureDispose = vi.spyOn(Texture.prototype, 'dispose')
    const instanceDispose = vi.spyOn(InstancedMesh.prototype, 'dispose')
    const setMatrixAt = InstancedMesh.prototype.setMatrixAt
    vi.spyOn(InstancedMesh.prototype, 'setMatrixAt').mockImplementation(function (
      this: InstancedMesh,
      index,
      matrix,
    ) {
      if (this.name === 'architectural-details') throw new Error('instance setup failed')
      return setMatrixAt.call(this, index, matrix)
    })
    expect(() => createHeatingDiorama()).toThrow('instance setup failed')
    expect(geometryDispose.mock.calls.length).toBeGreaterThan(40)
    expect(materialDispose.mock.calls.length).toBeGreaterThan(20)
    expect(textureDispose).toHaveBeenCalledTimes(6)
    expect(instanceDispose).toHaveBeenCalledOnce()
    for (const spy of [geometryDispose, materialDispose, textureDispose])
      expect(new Set(spy.mock.contexts).size).toBe(spy.mock.calls.length)
  })

  it('can use locally generated data textures when a 2D canvas is unavailable', () => {
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null)
    const model = create()
    expect(resources(model.root).textures.size).toBe(6)
    model.update(Number.NaN)
    expect(pose(model.root).every(Number.isFinite)).toBe(true)
  })
})
