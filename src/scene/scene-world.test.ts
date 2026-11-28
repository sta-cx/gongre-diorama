import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Box3, BufferGeometry, EventDispatcher, Fog, Material, Spherical, Vector3 } from 'three'
import type { Scene, PerspectiveCamera, Mesh, MeshStandardMaterial } from 'three'
import { createSceneWorld } from './scene-world'
import type { SceneSpeed } from './types'

interface ControlEvents {
  change: { source?: string }
}
const harness = vi.hoisted(() => ({
  renderers: [] as Array<{
    domElement: HTMLCanvasElement
    render: ReturnType<typeof vi.fn>
    dispose: ReturnType<typeof vi.fn>
    forceContextLoss: ReturnType<typeof vi.fn>
    shadowMap: { enabled: boolean; type: number; autoUpdate: boolean; needsUpdate: boolean }
  }>,
  controls: [] as Array<
    EventDispatcher<ControlEvents> & {
      target: Vector3
      minPolarAngle: number
      maxPolarAngle: number
      minAzimuthAngle: number
      maxAzimuthAngle: number
      minZoom: number
      maxZoom: number
      maxDistance: number
      dispose: ReturnType<typeof vi.fn>
      reset: ReturnType<typeof vi.fn>
    }
  >,
  failConstruction: false,
  failLookSetup: false,
  failLookRender: false,
  looks: [] as Array<{
    dispose: ReturnType<typeof vi.fn>
    setSize: ReturnType<typeof vi.fn>
    setTheme: ReturnType<typeof vi.fn>
    render: ReturnType<typeof vi.fn>
  }>,
}))

vi.mock('./scene-look', () => ({
  createSceneLook(
    renderer: { render: (scene: unknown, camera: unknown) => void },
    scene: unknown,
    camera: unknown,
  ) {
    if (harness.failLookSetup) throw new Error('photography unavailable')
    const look = {
      dispose: vi.fn(),
      setSize: vi.fn(),
      setTheme: vi.fn(),
      render: vi.fn(() => {
        if (harness.failLookRender) throw new Error('postprocessing failure')
        renderer.render(scene, camera)
      }),
    }
    harness.looks.push(look)
    return look
  },
}))

// Model craftsmanship is exercised separately. This fixture keeps world tests
// focused on the playback clock, real camera math and ownership boundaries.
vi.mock('./scene-diorama', async () => {
  const { Group, Mesh: ThreeMesh, BoxGeometry, MeshStandardMaterial } = await import('three')
  return {
    createHeatingDiorama() {
      const root = new Group()
      const names = [
        'supply-water-0',
        'return-water-0',
        'collection-signal-0',
        'steam-0',
        'utility-van',
      ]
      const moving = names.map((name, index) => {
        const object = new ThreeMesh(new BoxGeometry(0.5, 0.5, 0.5), new MeshStandardMaterial())
        object.name = name
        object.position.set(index - 2, 0.5, index - 2)
        root.add(object)
        return object
      })
      const pump = new ThreeMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial())
      pump.name = 'pump-rotor'
      root.add(pump)
      const base = new ThreeMesh(new BoxGeometry(32, 0.6, 24), new MeshStandardMaterial())
      base.position.y = -0.3
      root.add(base)
      const building = new ThreeMesh(new BoxGeometry(4, 8, 4), new MeshStandardMaterial())
      building.position.set(7, 4, -6)
      root.add(building)
      return {
        root,
        update(elapsed: number) {
          moving.forEach((object, index) => {
            object.position.x = index - 2 + elapsed
          })
          pump.rotation.z = elapsed * 1.6
        },
        setTheme: vi.fn(),
        dispose() {
          root.traverse((object) => {
            if (!(object instanceof ThreeMesh)) return
            object.geometry.dispose()
            ;(object.material as InstanceType<typeof MeshStandardMaterial>).dispose()
          })
        },
      }
    },
  }
})

// Keep real geometry, materials and animation. Only GPU and pointer-capture
// boundaries are unavailable in jsdom.
vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>()
  return {
    ...actual,
    WebGLRenderer: class {
      domElement = document.createElement('canvas')
      shadowMap = { enabled: false, type: 0, autoUpdate: true, needsUpdate: false }
      setRenderTarget = vi.fn()
      setPixelRatio = vi.fn()
      setSize = vi.fn()
      render = vi.fn()
      dispose = vi.fn()
      forceContextLoss = vi.fn()
      constructor() {
        if (harness.failConstruction) throw new Error('GPU unavailable')
        harness.renderers.push(this)
      }
    },
  }
})
vi.mock('three/addons/controls/OrbitControls.js', async () => {
  const { EventDispatcher: Dispatcher, Vector3: Vector } = await import('three')
  return {
    OrbitControls: class extends Dispatcher<ControlEvents> {
      target = new Vector()
      minAzimuthAngle = -Infinity
      maxAzimuthAngle = Infinity
      minPolarAngle = 0
      maxPolarAngle = Math.PI
      minZoom = 0
      maxZoom = Infinity
      maxDistance = Infinity
      update = vi.fn()
      saveState = vi.fn()
      reset = vi.fn(() => this.dispatchEvent({ type: 'change' }))
      dispose = vi.fn()
      constructor() {
        super()
        harness.controls.push(this)
      }
    },
  }
})

let frames: Map<number, FrameRequestCallback>
let host: HTMLDivElement
let resizeCallback: ResizeObserverCallback
let intersectionCallback: IntersectionObserverCallback
let resizeDisconnect: ReturnType<typeof vi.fn>
let intersectionDisconnect: ReturnType<typeof vi.fn>
let nextFrame: number
let bounds: { width: number; height: number }
const worlds: Array<ReturnType<typeof createSceneWorld>> = []
function flushFrame(time = 0) {
  const pending = [...frames.values()]
  frames.clear()
  pending.forEach((callback) => callback(time))
}
function create(paused = false, speed: SceneSpeed = 1) {
  const world = createSceneWorld(host)
  worlds.push(world)
  world.setPlayback(paused, speed)
  flushFrame()
  const renderer = harness.renderers.at(-1)!
  const [scene, camera] = renderer.render.mock.calls.at(-1)! as [Scene, PerspectiveCamera]
  return { world, renderer, scene, camera }
}
function intersect(visible: boolean) {
  intersectionCallback(
    [
      {
        target: host,
        isIntersecting: visible,
        intersectionRatio: visible ? 1 : 0,
        boundingClientRect: host.getBoundingClientRect(),
        intersectionRect: host.getBoundingClientRect(),
        rootBounds: null,
        time: 0,
      },
    ],
    {} as IntersectionObserver,
  )
}
function hidden(value: boolean) {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(value)
  document.dispatchEvent(new Event('visibilitychange'))
}
function key(canvas: HTMLCanvasElement, value: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    key: value,
    cancelable: true,
    bubbles: true,
    ...options,
  })
  canvas.dispatchEvent(event)
  return event
}
beforeEach(() => {
  harness.renderers.length = 0
  harness.controls.length = 0
  harness.failConstruction = false
  harness.failLookSetup = false
  harness.failLookRender = false
  harness.looks.length = 0
  frames = new Map()
  nextFrame = 0
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback)
    return nextFrame
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  resizeDisconnect = vi.fn()
  intersectionDisconnect = vi.fn()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: ResizeObserverCallback) {
        resizeCallback = callback
      }
      observe = vi.fn()
      disconnect = resizeDisconnect
    },
  )
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        intersectionCallback = callback
      }
      observe = vi.fn()
      disconnect = intersectionDisconnect
    },
  )
  host = document.createElement('div')
  document.body.append(host)
  bounds = { width: 1000, height: 650 }
  vi.spyOn(host, 'getBoundingClientRect').mockImplementation(() => ({
    ...bounds,
    top: 0,
    left: 0,
    right: bounds.width,
    bottom: bounds.height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  }))
})
afterEach(() => {
  worlds.splice(0).forEach((world) => world.dispose())
  host.remove()
  document.documentElement.classList.remove('dark')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('ambient heating miniature', () => {
  it.each([
    { width: 1000, height: 650 },
    { width: 350, height: 600 },
  ])(
    'fills a $width × $height wallpaper without scaling geometry and restores the framed view on exit',
    (size) => {
      bounds = size
      const { world, camera, scene } = create(true)
      const model = scene.getObjectByName('heating-community')!
      const originalBounds = new Box3().setFromObject(model)
      const originalPosition = camera.position.clone()
      const ground = scene.getObjectByName('studio-table') as Mesh
      const groundMaterial = ground.material as MeshStandardMaterial
      const originalGroundColor = groundMaterial.color.getHexString()
      const target = harness.controls[0].target
      world.setImmersive(true)
      flushFrame(1000)
      expect(camera.position.distanceTo(target)).toBeLessThan(
        originalPosition.distanceTo(target) * 0.9,
      )
      expect(new Box3().setFromObject(model).equals(originalBounds)).toBe(true)
      expect(model.scale.toArray()).toEqual([1, 1, 1])
      expect(ground.position.y).toBeCloseTo(0.098)
      expect(groundMaterial.color.getHexString()).toBe('879b7a')
      expect(frames.size).toBe(0)
      world.setImmersive(false)
      flushFrame(2000)
      expect(camera.position.distanceTo(originalPosition)).toBeLessThan(1e-8)
      expect(groundMaterial.color.getHexString()).toBe(originalGroundColor)
      expect(frames.size).toBe(0)
    },
  )

  it('keeps a paused wallpaper stationary on repeated immersive notifications and after disposal', () => {
    const { world, camera, renderer } = create(true)
    world.setImmersive(true)
    flushFrame(1000)
    const position = camera.position.clone()
    const renders = renderer.render.mock.calls.length
    world.setImmersive(true)
    expect(frames.size).toBe(0)
    expect(renderer.render).toHaveBeenCalledTimes(renders)
    world.dispose()
    world.setImmersive(false)
    expect(camera.position.equals(position)).toBe(true)
    expect(frames.size).toBe(0)
  })

  it('uses a photographic perspective camera and resizes the postprocessing pipeline', () => {
    const { camera } = create(true)
    expect(camera.isPerspectiveCamera).toBe(true)
    expect(harness.looks).toHaveLength(1)
    expect(harness.looks[0].setSize).toHaveBeenLastCalledWith(1000, 650, expect.any(Number))
  })

  it('keeps the entire miniature before the far plane and fog at the maximum portrait zoom-out', () => {
    bounds = { width: 350, height: 600 }
    const { camera, scene } = create(true)
    const controls = harness.controls[0]
    const direction = camera.position.clone().sub(controls.target).normalize()
    camera.position.copy(controls.target).addScaledVector(direction, controls.maxDistance)
    camera.updateMatrixWorld(true)
    const box = new Box3().setFromObject(scene.getObjectByName('heating-community')!)
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const point = new Vector3(x, y, z)
          expect(point.clone().project(camera).z).toBeLessThan(1)
          expect(-point.applyMatrix4(camera.matrixWorldInverse).z).toBeLessThan(
            (scene.fog as Fog).near,
          )
        }
  })

  it.each(['setup', 'render'])(
    'retains the miniature when photography fails during %s',
    (stage) => {
      harness.failLookSetup = stage === 'setup'
      const { renderer, world } = create()
      const error = vi.fn()
      host.addEventListener('collection-scene-error', error)
      harness.failLookRender = stage === 'render'
      flushFrame(1000)
      expect(host.querySelector('canvas')).toBe(renderer.domElement)
      expect(renderer.render).toHaveBeenCalled()
      expect(error).not.toHaveBeenCalled()
      if (stage === 'render') expect(harness.looks[0].dispose).toHaveBeenCalledOnce()
      world.dispose()
    },
  )
  it('continuously moves water, collection signals, pump, steam and van with accessible canvas', () => {
    const { scene, renderer } = create()
    const names = [
      'supply-water-0',
      'return-water-0',
      'collection-signal-0',
      'steam-0',
      'utility-van',
    ]
    const objects = names.map((name) => scene.getObjectByName(name)!)
    const positions = objects.map((object) => object.position.clone())
    flushFrame(1000)
    objects.forEach((object, index) =>
      expect(object.position.distanceTo(positions[index]), names[index]).toBeGreaterThan(0.3),
    )
    expect(scene.getObjectByName('pump-rotor')!.rotation.z).toBeCloseTo(1.6)
    expect(renderer.domElement.getAttribute('aria-label')).toMatch(/供热.*水流.*采集/)
    expect(renderer.domElement.tabIndex).toBe(0)
    expect(renderer.domElement.getAttribute('aria-label')).toMatch(/方向键.*放大.*缩小/)
    expect(renderer.shadowMap.autoUpdate).toBe(false)
    expect(frames.size).toBe(1)
  })
  it.each([0.5, 1, 2] as const)(
    'uses elapsed time at %s× and limits drawing to about 30 FPS',
    (speed) => {
      const { scene, renderer } = create(false, speed)
      flushFrame(16)
      expect(renderer.render).toHaveBeenCalledTimes(1)
      flushFrame(34)
      expect(renderer.render).toHaveBeenCalledTimes(2)
      flushFrame(1000)
      expect(scene.getObjectByName('pump-rotor')!.rotation.z).toBeCloseTo(1.6 * speed)
    },
  )
  it('holds animation still while paused, draws on demand, and resumes without catchup', () => {
    const { world, scene, renderer } = create()
    flushFrame(1000)
    world.setPlayback(true, 1)
    flushFrame(2000)
    const pump = scene.getObjectByName('pump-rotor')!
    expect(pump.rotation.z).toBeCloseTo(1.6)
    expect(frames.size).toBe(0)
    const renders = renderer.render.mock.calls.length
    harness.controls[0].dispatchEvent({ type: 'change' })
    world.reset()
    flushFrame(50_000)
    expect(renderer.render).toHaveBeenCalledTimes(renders + 1)
    expect(frames.size).toBe(0)
    expect(pump.rotation.z).toBeCloseTo(1.6)
    world.setPlayback(false, 2)
    flushFrame(60_000)
    expect(pump.rotation.z).toBeCloseTo(1.6)
    flushFrame(60_500)
    expect(pump.rotation.z).toBeCloseTo(3.2)
  })
  it('changes speed without resetting the animation', () => {
    const { world, scene } = create()
    flushFrame(1000)
    world.setPlayback(false, 0.5)
    flushFrame(1100)
    expect(scene.getObjectByName('pump-rotor')!.rotation.z).toBeCloseTo(1.6)
    flushFrame(2100)
    expect(scene.getObjectByName('pump-rotor')!.rotation.z).toBeCloseTo(2.4)
  })

  it('rotates the real camera and changes its projection with canvas-local keys while paused', () => {
    const { camera, renderer, scene } = create(true)
    const canvas = renderer.domElement
    canvas.focus()
    expect(document.activeElement).toBe(canvas)
    const originalPosition = camera.position.clone()
    const originalMatrix = camera.matrixWorld.clone()
    const originalProjection = camera.projectionMatrix.clone()
    expect(key(canvas, 'ArrowLeft').defaultPrevented).toBe(true)
    expect(camera.position.distanceTo(originalPosition)).toBeGreaterThan(1)
    expect(camera.matrixWorld.equals(originalMatrix)).toBe(false)
    key(canvas, 'ArrowRight')
    expect(camera.position.distanceTo(originalPosition)).toBeLessThan(1e-8)
    key(canvas, 'ArrowUp')
    expect(camera.position.y).toBeGreaterThan(originalPosition.y)
    key(canvas, 'ArrowDown')
    expect(camera.position.distanceTo(originalPosition)).toBeLessThan(1e-8)
    expect(key(canvas, '+', { shiftKey: true }).defaultPrevented).toBe(true)
    expect(camera.zoom).toBeGreaterThan(1)
    expect(camera.projectionMatrix.equals(originalProjection)).toBe(false)
    key(canvas, '-')
    expect(camera.zoom).toBeCloseTo(1)
    key(canvas, '=')
    expect(camera.zoom).toBeGreaterThan(1)
    expect(frames.size).toBe(1)
    flushFrame(1000)
    expect(frames.size).toBe(0)
    expect(scene.getObjectByName('pump-rotor')!.rotation.z).toBe(0)
  })

  it('clamps keyboard orbit angles and zoom to the OrbitControls limits', () => {
    const { camera, renderer } = create(true)
    const controls = harness.controls[0]
    controls.minAzimuthAngle = 0.4
    controls.maxAzimuthAngle = 1
    controls.minPolarAngle = 0.5
    controls.maxPolarAngle = 1.1
    const orbit = () => new Spherical().setFromVector3(camera.position.clone().sub(controls.target))
    for (let i = 0; i < 100; i++) key(renderer.domElement, 'ArrowLeft')
    expect(orbit().theta).toBeCloseTo(0.4)
    for (let i = 0; i < 100; i++) key(renderer.domElement, 'ArrowRight')
    expect(orbit().theta).toBeCloseTo(1)
    for (let i = 0; i < 100; i++) key(renderer.domElement, 'ArrowUp')
    expect(orbit().phi).toBeCloseTo(0.5)
    for (let i = 0; i < 100; i++) key(renderer.domElement, 'ArrowDown')
    expect(orbit().phi).toBeCloseTo(1.1)
    for (let i = 0; i < 100; i++) key(renderer.domElement, '+')
    expect(camera.zoom).toBe(3)
    for (let i = 0; i < 100; i++) key(renderer.domElement, '-')
    expect(camera.zoom).toBe(0.7)
  })

  it('leaves modified shortcuts, unrelated keys and keys outside the canvas alone', () => {
    const { camera, renderer } = create(true)
    const position = camera.position.clone()
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      expect(key(renderer.domElement, 'ArrowLeft', modifier).defaultPrevented).toBe(false)
      expect(key(renderer.domElement, '+', modifier).defaultPrevented).toBe(false)
    }
    for (const value of ['Tab', ' ', 'Enter', 'Home', 'r']) {
      expect(key(renderer.domElement, value).defaultPrevented).toBe(false)
    }
    const outside = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true })
    document.dispatchEvent(outside)
    expect(outside.defaultPrevented).toBe(false)
    expect(camera.position.equals(position)).toBe(true)
    expect(camera.zoom).toBe(1)
    expect(frames.size).toBe(0)
  })

  it('removes keyboard handling on dispose and never moves the detached camera again', () => {
    const { world, camera, renderer } = create(true)
    const removeListener = vi.spyOn(renderer.domElement, 'removeEventListener')
    world.dispose()
    const position = camera.position.clone()
    const projection = camera.projectionMatrix.clone()
    expect(key(renderer.domElement, 'ArrowRight').defaultPrevented).toBe(false)
    expect(key(renderer.domElement, '+').defaultPrevented).toBe(false)
    expect(camera.position.equals(position)).toBe(true)
    expect(camera.projectionMatrix.equals(projection)).toBe(true)
    expect(camera.zoom).toBe(1)
    expect(frames.size).toBe(0)
    expect(removeListener.mock.calls.map(([name]) => name)).toContain('keydown')
  })
  it.each(['hidden', 'offscreen', 'zero-size'])(
    'suspends when %s and resets the elapsed clock on return',
    (reason) => {
      const { scene, world } = create()
      flushFrame(1000)
      if (reason === 'hidden') hidden(true)
      if (reason === 'offscreen') intersect(false)
      if (reason === 'zero-size') {
        bounds.width = 0
        resizeCallback([], {} as ResizeObserver)
      }
      expect(frames.size).toBe(0)
      world.reset()
      expect(frames.size).toBe(0)
      if (reason === 'hidden') hidden(false)
      if (reason === 'offscreen') intersect(true)
      if (reason === 'zero-size') {
        bounds.width = 1000
        resizeCallback([], {} as ResizeObserver)
      }
      flushFrame(60_000)
      expect(scene.getObjectByName('pump-rotor')!.rotation.z).toBeCloseTo(1.6)
      flushFrame(61_000)
      expect(scene.getObjectByName('pump-rotor')!.rotation.z).toBeCloseTo(3.2)
    },
  )
  it('updates a paused theme without starting a loop or moving the camera', async () => {
    const { scene, camera, renderer } = create(true)
    const background = scene.background!.clone()
    const position = camera.position.clone()
    document.documentElement.classList.add('dark')
    await new Promise((resolve) => setTimeout(resolve, 0))
    flushFrame(1000)
    expect(scene.background).not.toEqual(background)
    expect(camera.position.equals(position)).toBe(true)
    expect(renderer.render).toHaveBeenCalledTimes(2)
    expect(frames.size).toBe(0)
  })
  it.each([
    { width: 1200, height: 650 },
    { width: 350, height: 500 },
  ])('fits inside a $width × $height viewport', (size) => {
    bounds = size
    const { scene, camera } = create(true)
    camera.lookAt(harness.controls[0].target)
    camera.updateMatrixWorld(true)
    const box = new Box3().setFromObject(scene.getObjectByName('heating-community')!)
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const point = new Vector3(x, y, z).project(camera)
          expect(Math.abs(point.x)).toBeLessThan(1)
          expect(Math.abs(point.y)).toBeLessThan(1)
        }
  })
  it('releases GPU resources once, observers, listeners, controls, canvas and pending frames', () => {
    const themeDisconnect = vi.spyOn(MutationObserver.prototype, 'disconnect')
    const documentListener = vi.spyOn(document, 'removeEventListener')
    const { world, scene, renderer } = create()
    const resources = new Set<{ dispose(): void }>()
    scene.traverse((object) => {
      if ('shadow' in object) resources.add(object.shadow as { dispose(): void })
      if (!('geometry' in object) || !('material' in object)) return
      const mesh = object as Mesh
      resources.add(mesh.geometry)
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      materials.forEach((material) => resources.add(material))
    })
    const spies = [...resources].map((resource) => vi.spyOn(resource, 'dispose'))
    const listener = vi.spyOn(renderer.domElement, 'removeEventListener')
    const pending = [...frames.values()]
    world.dispose()
    world.dispose()
    pending.forEach((callback) => callback(10_000))
    expect(spies.every((spy) => spy.mock.calls.length === 1)).toBe(true)
    expect(resizeDisconnect).toHaveBeenCalledOnce()
    expect(intersectionDisconnect).toHaveBeenCalledOnce()
    expect(themeDisconnect).toHaveBeenCalledOnce()
    expect(harness.controls[0].dispose).toHaveBeenCalledOnce()
    expect(renderer.dispose).toHaveBeenCalledOnce()
    expect(renderer.forceContextLoss).toHaveBeenCalledOnce()
    expect(host.querySelector('canvas')).toBeNull()
    expect(frames.size).toBe(0)
    expect(listener.mock.calls.map(([name]) => name)).toContain('webglcontextlost')
    expect(documentListener.mock.calls.map(([name]) => name)).toContain('visibilitychange')
    resizeCallback([], {} as ResizeObserver)
    intersect(true)
    world.setPlayback(false, 2)
    expect(frames.size).toBe(0)
  })
  it('reports context loss once and immediately releases the running scene', () => {
    const { renderer } = create()
    const fallback = vi.fn()
    host.addEventListener('collection-scene-error', fallback)
    const event = new Event('webglcontextlost', { cancelable: true })
    renderer.domElement.dispatchEvent(event)
    renderer.domElement.dispatchEvent(new Event('webglcontextlost'))
    expect(event.defaultPrevented).toBe(true)
    expect(fallback).toHaveBeenCalledOnce()
    expect(renderer.dispose).toHaveBeenCalledOnce()
    expect(intersectionDisconnect).toHaveBeenCalledOnce()
    expect(frames.size).toBe(0)
    expect(host.querySelector('canvas')).toBeNull()
  })
  it('reports a render-time GPU failure and prevents further scheduling', () => {
    const { world, renderer } = create()
    const fallback = vi.fn()
    host.addEventListener('collection-scene-error', fallback)
    renderer.render.mockImplementation(() => {
      throw new Error('GPU render failure')
    })
    flushFrame(1000)
    expect(fallback).toHaveBeenCalledOnce()
    expect(renderer.dispose).toHaveBeenCalledOnce()
    expect(host.querySelector('canvas')).toBeNull()
    harness.controls[0].dispatchEvent({ type: 'change' })
    world.setPlayback(false, 2)
    expect(frames.size).toBe(0)
  })
  it('cleans partial initialization if WebGL cannot be constructed', () => {
    harness.failConstruction = true
    expect(() => createSceneWorld(host)).toThrow()
    expect(host.querySelector('canvas')).toBeNull()
    expect(frames.size).toBe(0)
  })

  it('releases the GPU and every allocated resource if setup fails after building the miniature', () => {
    const geometryDispose = vi.spyOn(BufferGeometry.prototype, 'dispose')
    const materialDispose = vi.spyOn(Material.prototype, 'dispose')
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor() {
          throw new Error('observer setup failed')
        }
      },
    )
    expect(() => createSceneWorld(host)).toThrow('observer setup failed')
    expect(geometryDispose.mock.calls.length).toBeGreaterThan(5)
    expect(materialDispose.mock.calls.length).toBeGreaterThan(0)
    expect(new Set(geometryDispose.mock.contexts).size).toBe(geometryDispose.mock.calls.length)
    expect(new Set(materialDispose.mock.contexts).size).toBe(materialDispose.mock.calls.length)
    expect(harness.renderers[0].dispose).toHaveBeenCalledOnce()
    expect(harness.renderers[0].forceContextLoss).toHaveBeenCalledOnce()
    expect(harness.controls[0].dispose).toHaveBeenCalledOnce()
    expect(host.querySelector('canvas')).toBeNull()
    expect(frames.size).toBe(0)
  })
})
