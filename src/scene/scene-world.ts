import {
  ACESFilmicToneMapping,
  Box3,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  Spherical,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createHeatingDiorama } from './scene-diorama'
import { createSceneLook, type SceneLook } from './scene-look'
import type { SceneSpeed } from './types'

export interface SceneWorld {
  setPlayback(paused: boolean, speed: SceneSpeed): void
  setImmersive(immersive: boolean): void
  reset(): void
  dispose(): void
}

/** Local miniature, photographic lens and input lifecycle, with no business state. */
export function createSceneWorld(host: HTMLElement): SceneWorld {
  const scene = new Scene()
  const camera = new PerspectiveCamera(28, 1, 0.1, 320)
  const sun = new DirectionalLight('#ffead0', 4)
  const ambient = new HemisphereLight('#dfe9f5', '#a8957a', 0.62)
  const fill = new DirectionalLight('#dbe6ff', 0.4)
  const floorGeometry = new PlaneGeometry(1200, 1200)
  const floorMaterial = new MeshStandardMaterial({ color: '#d6c8ae', roughness: 0.93 })
  const floor = new Mesh(floorGeometry, floorMaterial)
  const worldBounds = new Box3()
  const corner = new Vector3()
  const direction = new Vector3()
  const inverseRotation = new Quaternion()
  const target = new Vector3(0, 2, 0)
  const defaultDirection = new Vector3(29, 25, 35).normalize()
  const portraitDirection = new Vector3(44, 46, 13).normalize()
  const orbitOffset = new Vector3()
  const keyboardOrbit = new Spherical()
  let model: ReturnType<typeof createHeatingDiorama> | undefined
  let renderer: WebGLRenderer | undefined
  let look: SceneLook | undefined
  let controls: OrbitControls | undefined
  let resizeObserver: ResizeObserver | undefined
  let themeObserver: MutationObserver | undefined
  let intersectionObserver: IntersectionObserver | undefined
  let frame: number | null = null
  let disposed = false
  let width = 0
  let height = 0
  let inView = true
  let paused = true
  let speed: SceneSpeed = 1
  let elapsed = 0
  let previousTime: number | null = null
  let lastDraw: number | null = null
  let shadowStep = -1
  let dirty = true
  let dark = document.documentElement.classList.contains('dark')
  let fogNear = 120
  let fogFar = 260
  let portrait: boolean | undefined
  let immersive = false

  function drawable() {
    return !disposed && !document.hidden && inView && width > 0 && height > 0
  }
  function stopClock() {
    if (frame !== null) cancelAnimationFrame(frame)
    frame = null
    previousTime = null
    lastDraw = null
  }
  function schedule() {
    if (frame === null && drawable() && (dirty || !paused)) frame = requestAnimationFrame(draw)
  }
  function invalidate() {
    dirty = true
    schedule()
  }
  function render() {
    if (!renderer) return
    if (look) {
      try {
        look.render(elapsed)
        return
      } catch {
        // A failed optional lens must not discard the entire miniature.
        look.dispose()
        look = undefined
        renderer.setRenderTarget(null)
        renderer.autoClear = true
        host.dataset.sceneRendering = 'standard'
      }
    }
    renderer.render(scene, camera)
  }
  function draw(now: number) {
    frame = null
    if (!drawable() || !renderer) {
      stopClock()
      return
    }
    if (!paused && previousTime !== null)
      elapsed += (Math.max(0, now - previousTime) / 1000) * speed
    previousTime = now
    if (dirty || lastDraw === null || now - lastDraw >= 1000 / 30 - 0.1) {
      try {
        model?.update(elapsed)
        // Slow-moving props receive fresh shadows; the high-resolution map is
        // not rebuilt for every skipped display frame.
        const nextShadowStep = Math.floor(elapsed * 10)
        if (nextShadowStep !== shadowStep) {
          renderer.shadowMap.needsUpdate = true
          shadowStep = nextShadowStep
        }
        render()
        dirty = false
        lastDraw = now
      } catch {
        fail()
        return
      }
    }
    schedule()
  }
  function setPlayback(nextPaused: boolean, nextSpeed: SceneSpeed) {
    if (disposed || (paused === nextPaused && speed === nextSpeed)) return
    paused = nextPaused
    speed = nextSpeed
    stopClock()
    invalidate()
  }
  function visibilityChanged() {
    if (disposed) return
    stopClock()
    invalidate()
  }
  function fitCamera() {
    if (width <= 0 || height <= 0) return
    camera.aspect = width / height
    camera.lookAt(target)
    inverseRotation.copy(camera.quaternion).invert()
    direction.copy(camera.position).sub(target).normalize()
    const verticalTan = Math.tan((camera.fov * Math.PI) / 360)
    const horizontalTan = verticalTan * camera.aspect
    let distance = 0
    for (const x of [worldBounds.min.x, worldBounds.max.x])
      for (const y of [worldBounds.min.y, worldBounds.max.y])
        for (const z of [worldBounds.min.z, worldBounds.max.z]) {
          corner.set(x, y, z).sub(target).applyQuaternion(inverseRotation)
          distance = Math.max(
            distance,
            corner.z + Math.abs(corner.x) / horizontalTan,
            corner.z + Math.abs(corner.y) / verticalTan,
          )
        }
    // The page frames the complete miniature. Wallpaper viewing lets the outer
    // landscape continue beyond the screen, without changing any model scale.
    const framing = immersive ? (portrait ? 0.56 : 0.68) : 1.045
    camera.position.copy(target).addScaledVector(direction, distance * framing)
    camera.lookAt(target)
    if (controls) {
      controls.minDistance = distance * 0.4
      controls.maxDistance = distance * 2.5
    }
    // Portrait framing permits a much larger orbit radius. Keep the complete
    // model in front of both the far plane and the studio's background fog.
    fogNear = Math.max(190, distance * 2.5 + worldBounds.getSize(corner).length())
    fogFar = fogNear + 120
    camera.far = fogFar + 10
    if (scene.fog instanceof Fog) {
      scene.fog.near = fogNear
      scene.fog.far = fogFar
    }
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
  }
  function resize() {
    if (disposed || !renderer) return
    const bounds = host.getBoundingClientRect()
    width = bounds.width
    height = bounds.height
    if (width <= 0 || height <= 0) {
      stopClock()
      return
    }
    const ratio = Math.min(window.devicePixelRatio || 1, 2, 1800 / Math.max(width, height))
    renderer.setPixelRatio(ratio)
    renderer.setSize(width, height, false)
    const nextPortrait = width / height < 0.85
    if (nextPortrait !== portrait) {
      portrait = nextPortrait
      camera.position
        .copy(target)
        .addScaledVector(portrait ? portraitDirection : defaultDirection, 60)
      camera.lookAt(target)
    }
    fitCamera()
    look?.setSize(width, height, ratio)
    stopClock()
    invalidate()
  }
  function applyTheme() {
    if (disposed) return
    dark = document.documentElement.classList.contains('dark')
    model?.setTheme(dark)
    const backdrop = immersive ? (dark ? '#263e37' : '#acbaa2') : dark ? '#15212d' : '#e2d7c1'
    scene.background = new Color(backdrop)
    scene.fog = new Fog(backdrop, fogNear, fogFar)
    floorMaterial.color.set(
      immersive ? (dark ? '#536d60' : '#879b7a') : dark ? '#243441' : '#cfbfa3',
    )
    // The lawn continues beyond the screen in wallpaper mode. The raised
    // ground apron meets this floor instead of casting a floating island edge.
    floor.position.y = immersive ? 0.098 : worldBounds.min.y - 0.025
    ambient.intensity = dark ? 0.48 : 0.62
    ambient.color.set(dark ? '#9ebddc' : '#dfe9f5')
    sun.intensity = dark ? 0.85 : 4
    sun.color.set(dark ? '#acbdde' : '#ffead0')
    fill.intensity = dark ? 0.45 : 0.4
    if (renderer) {
      renderer.toneMappingExposure = dark ? 0.95 : 0.98
      renderer.shadowMap.needsUpdate = true
    }
    look?.setTheme(dark)
    invalidate()
  }
  function reset() {
    if (disposed) return
    controls?.reset()
    camera.zoom = 1
    camera.position
      .copy(target)
      .addScaledVector(portrait ? portraitDirection : defaultDirection, 60)
    controls?.target.copy(target)
    camera.lookAt(target)
    controls?.update()
    fitCamera()
    invalidate()
  }
  function setImmersive(nextImmersive: boolean) {
    if (disposed || immersive === nextImmersive) return
    immersive = nextImmersive
    fitCamera()
    applyTheme()
  }
  function keyDown(event: KeyboardEvent) {
    if (disposed || !controls || event.ctrlKey || event.metaKey || event.altKey) return
    const horizontal = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    const vertical = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
    if (horizontal || vertical) {
      keyboardOrbit.setFromVector3(orbitOffset.copy(camera.position).sub(controls.target))
      keyboardOrbit.theta = Math.max(
        controls.minAzimuthAngle,
        Math.min(controls.maxAzimuthAngle, keyboardOrbit.theta + (horizontal * Math.PI) / 24),
      )
      keyboardOrbit.phi = Math.max(
        controls.minPolarAngle,
        Math.min(controls.maxPolarAngle, keyboardOrbit.phi + (vertical * Math.PI) / 24),
      )
      keyboardOrbit.makeSafe()
      camera.position.copy(controls.target).add(orbitOffset.setFromSpherical(keyboardOrbit))
      camera.lookAt(controls.target)
    } else if (event.key === '+' || event.key === '=' || event.key === '-') {
      camera.zoom = Math.max(
        controls.minZoom,
        Math.min(controls.maxZoom, camera.zoom * (event.key === '-' ? 1 / 1.15 : 1.15)),
      )
      camera.updateProjectionMatrix()
    } else return
    event.preventDefault()
    controls.update()
    camera.updateMatrixWorld(true)
    invalidate()
  }
  function contextLost(event: Event) {
    event.preventDefault()
    fail()
  }
  function fail() {
    if (disposed) return
    dispose()
    host.dispatchEvent(new Event('collection-scene-error'))
  }
  function dispose() {
    if (disposed) return
    disposed = true
    stopClock()
    resizeObserver?.disconnect()
    themeObserver?.disconnect()
    intersectionObserver?.disconnect()
    document.removeEventListener('visibilitychange', visibilityChanged)
    controls?.removeEventListener('change', invalidate)
    controls?.dispose()
    const canvas = renderer?.domElement
    canvas?.removeEventListener('keydown', keyDown)
    canvas?.removeEventListener('webglcontextlost', contextLost)
    look?.dispose()
    look = undefined
    model?.dispose()
    model = undefined
    floorGeometry.dispose()
    floorMaterial.dispose()
    sun.shadow.dispose()
    fill.shadow.dispose()
    renderer?.dispose()
    renderer?.forceContextLoss()
    canvas?.remove()
    scene.clear()
    delete host.dataset.sceneRendering
  }
  try {
    renderer = new WebGLRenderer({
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    })
    renderer.outputColorSpace = SRGBColorSpace
    renderer.toneMapping = ACESFilmicToneMapping
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = PCFShadowMap
    renderer.shadowMap.autoUpdate = false
    renderer.shadowMap.needsUpdate = true
    const canvas = renderer.domElement
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    canvas.style.display = 'block'
    canvas.style.touchAction = 'none'
    canvas.tabIndex = 0
    canvas.setAttribute('role', 'img')
    canvas.setAttribute(
      'aria-label',
      '供热小世界：微缩换热站内泵轮转动，红蓝管道水流循环，楼宇采集信号汇入网关，巡检员和车辆缓缓穿行。方向键旋转，+ 或 = 放大，减号缩小。',
    )
    host.append(canvas)
    canvas.addEventListener('keydown', keyDown)
    canvas.addEventListener('webglcontextlost', contextLost)
    model = createHeatingDiorama()
    model.root.name = 'heating-community'
    scene.add(model.root)
    model.update(0)
    worldBounds.setFromObject(model.root)
    floor.rotation.x = -Math.PI / 2
    floor.position.y = worldBounds.min.y - 0.025
    floor.receiveShadow = true
    floor.name = 'studio-table'
    scene.add(floor, ambient, fill, sun, sun.target)
    sun.position.set(-24, 38, -18)
    sun.target.position.set(0, 0, 0)
    fill.position.set(30, 18, 30)
    sun.castShadow = true
    sun.shadow.mapSize.set(4096, 4096)
    // Keep the expanded park and neighborhood inside the same shadow field.
    const shadowExtent = Math.max(28, worldBounds.getSize(corner).length() * 0.58)
    Object.assign(sun.shadow.camera, {
      left: -shadowExtent,
      right: shadowExtent,
      top: shadowExtent,
      bottom: -shadowExtent,
      near: 0.5,
      far: 130,
    })
    sun.shadow.camera.updateProjectionMatrix()
    sun.shadow.normalBias = 0.025
    sun.shadow.bias = -0.00025
    sun.shadow.radius = 2.2
    camera.position.copy(target).addScaledVector(defaultDirection, 60)
    camera.lookAt(target)
    controls = new OrbitControls(camera, canvas)
    controls.target.copy(target)
    controls.enableDamping = false
    controls.enablePan = false
    controls.minZoom = 0.7
    controls.maxZoom = 3
    controls.minPolarAngle = 0.35
    controls.maxPolarAngle = 1.3
    controls.update()
    controls.saveState()
    controls.addEventListener('change', invalidate)
    try {
      look = createSceneLook(renderer, scene, camera)
      host.dataset.sceneRendering = 'photographic'
    } catch {
      host.dataset.sceneRendering = 'standard'
    }
    resizeObserver = new ResizeObserver(() => {
      try {
        resize()
      } catch {
        fail()
      }
    })
    resizeObserver.observe(host)
    themeObserver = new MutationObserver(() => {
      try {
        applyTheme()
      } catch {
        fail()
      }
    })
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    })
    if (typeof IntersectionObserver !== 'undefined') {
      intersectionObserver = new IntersectionObserver((entries) => {
        if (disposed) return
        for (const entry of entries) if (entry.target === host) inView = entry.isIntersecting
        visibilityChanged()
      })
      intersectionObserver.observe(host)
    }
    document.addEventListener('visibilitychange', visibilityChanged)
    resize()
    applyTheme()
    return { setPlayback, setImmersive, reset, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
