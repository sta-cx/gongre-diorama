import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Box3, InstancedMesh, Matrix4, Mesh, Raycaster, Vector3 } from 'three'
import type { Object3D } from 'three'
import { OBB } from 'three/addons/math/OBB.js'
import { createHeatingDiorama } from './scene-diorama'
import type { HeatingDiorama } from './scene-diorama'

let model: HeatingDiorama
const envelopes = new Map<string, Box3>()

function localBounds(actor: Object3D) {
  actor.updateWorldMatrix(true, true)
  const inverse = actor.matrixWorld.clone().invert()
  const bounds = new Box3()
  actor.traverse((object) => {
    if (!(object instanceof Mesh)) return
    if (object instanceof InstancedMesh) object.computeBoundingBox()
    else if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
    const box = object instanceof InstancedMesh ? object.boundingBox! : object.geometry.boundingBox!
    bounds.union(
      box.clone().applyMatrix4(new Matrix4().multiplyMatrices(inverse, object.matrixWorld)),
    )
  })
  return bounds
}

function actorFootprint(name: string) {
  const actor = model.root.getObjectByName(name)!
  actor.updateWorldMatrix(true, false)
  // Include a small safety gap around the real, articulated model's envelope.
  return worldBounds(envelopes.get(name)!.clone().expandByScalar(0.025), actor.matrixWorld)
}

function worldBounds(box: Box3, matrix: Matrix4) {
  const bounds = new OBB().fromBox3(box)
  const center = bounds.center.clone().applyMatrix4(matrix)
  bounds.applyMatrix4(matrix)
  // OBB.applyMatrix4 rotates the axes but only translates its local centre.
  bounds.center.copy(center)
  return bounds
}

function actorParts(name: string) {
  const actor = model.root.getObjectByName(name)!
  actor.updateWorldMatrix(true, true)
  const parts: OBB[] = []
  const instance = new Matrix4()
  actor.traverse((object) => {
    if (!(object instanceof Mesh)) return
    if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
    const box = object.geometry.boundingBox!.clone().expandByScalar(0.025)
    if (object instanceof InstancedMesh) {
      for (let i = 0; i < object.count; i++) {
        object.getMatrixAt(i, instance)
        parts.push(worldBounds(box, instance.clone().premultiply(object.matrixWorld)))
      }
    } else parts.push(worldBounds(box, object.matrixWorld))
  })
  return parts
}

function actorsOverlap() {
  if (!actorFootprint('park-walker').intersectsOBB(actorFootprint('park-cyclist'))) return false
  // The bicycle's rectangular envelope includes empty space beside its wheels.
  // Check the real component boxes rather than treating that space as solid.
  const cyclist = actorParts('park-cyclist')
  return actorParts('park-walker').some((part) =>
    cyclist.some((other) => part.intersectsOBB(other)),
  )
}

function parkBenches() {
  const park = model.root.getObjectByName('meadow-park')!
  return park.children
    .filter((object) => object.name === 'park-bench')
    .map((bench) => {
      bench.updateWorldMatrix(true, false)
      // Batching moves the slats into park-owned instances. This conservative
      // 1.8m × 0.6m fixture encloses their authored seat, backrest and supports.
      return new OBB()
        .fromBox3(new Box3(new Vector3(-0.9, 0, -0.3), new Vector3(0.9, 1.1, 0.3)))
        .applyMatrix4(bench.matrixWorld)
    })
}

beforeAll(() => {
  // Only the unavailable 2D canvas boundary is replaced; geometry, batching and
  // the shared playback clock all come from the production model.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        fillRect() {},
        fillText() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        stroke() {},
      }) as unknown as CanvasRenderingContext2D,
  )
  model = createHeatingDiorama()
  for (let i = 0; i <= 32; i++) {
    model.update(i / 8)
    for (const name of ['park-walker', 'park-cyclist']) {
      const bounds = localBounds(model.root.getObjectByName(name)!)
      const envelope = envelopes.get(name)
      if (envelope) envelope.union(bounds)
      else envelopes.set(name, bounds)
    }
  }
})

afterAll(() => {
  model?.dispose()
  vi.restoreAllMocks()
})

describe('park promenade actor clearance', () => {
  it.each([
    ['park-cyclist', 36.299],
    ['park-walker', 95.993],
  ] as const)('keeps %s clear of the benches at the reported collision time %ss', (name, time) => {
    model.update(time)
    const actor = actorFootprint(name)
    for (const bench of parkBenches()) expect(actor.intersectsOBB(bench)).toBe(false)
  })

  it('keeps both actors clear of every promenade bench over complete laps', () => {
    const benches = parkBenches()
    expect(benches).toHaveLength(4)
    for (let step = 0; step <= 1100; step++) {
      model.update(step / 10)
      for (const name of ['park-walker', 'park-cyclist']) {
        const actor = actorFootprint(name)
        for (const bench of benches)
          expect(
            actor.intersectsOBB(bench),
            `${name} at ${step / 10}s near bench ${bench.center.toArray()}`,
          ).toBe(false)
      }
    }
  })

  it('separates the walker and bicycle at the reported 183.621s catch-up', () => {
    model.update(183.621)
    expect(actorsOverlap()).toBe(false)
  })

  it('keeps the actors separated through their full 4510s relative repeat cycle', () => {
    // lcm(110s, 82s) = 4510s. Include all 14 exact catch-ups of the old
    // centreline trajectories as well as half-second samples between them.
    const times = Array.from({ length: 9021 }, (_, i) => i / 2)
    for (let lap = 1; lap <= 14; lap++) times.push((lap - 0.43) / (1 / 82 - 1 / 110))
    for (const time of times) {
      model.update(time)
      expect(actorsOverlap(), `actor overlap at ${time}s`).toBe(false)
    }
  })

  it('keeps the complete actor footprints inside the actual promenade ribbon', () => {
    const path = model.root.getObjectByName('meadow-promenade')!
    path.updateWorldMatrix(true, false)
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0))
    for (const [name, duration] of [
      ['park-walker', 110],
      ['park-cyclist', 82],
    ] as const) {
      const actor = model.root.getObjectByName(name)!
      const bounds = envelopes.get(name)!
      for (let i = 0; i <= 512; i++) {
        const time = (duration * i) / 512
        model.update(time)
        actor.updateWorldMatrix(true, false)
        for (const x of [bounds.min.x, bounds.max.x])
          for (const z of [bounds.min.z, bounds.max.z]) {
            ray.ray.origin.set(x, 0, z).applyMatrix4(actor.matrixWorld).setY(3)
            expect(
              ray.intersectObject(path).length,
              `${name} footprint at ${time}s`,
            ).toBeGreaterThan(0)
          }
      }
    }
  })

  it('reconstructs the same lane pose when playback revisits a time', () => {
    model.update(183.621)
    const actors = ['park-walker', 'park-cyclist'].map((name) => model.root.getObjectByName(name)!)
    const expected = actors.map((actor) => [
      ...actor.position.toArray(),
      ...actor.quaternion.toArray(),
    ])
    model.update(4510)
    model.update(183.621)
    expect(
      actors.map((actor) => [...actor.position.toArray(), ...actor.quaternion.toArray()]),
    ).toEqual(expected)
  })
})
