import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  Color,
  Line,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  Texture,
  WebGLRenderTarget,
} from 'three'
import type { WebGLRenderer, WebGLProgram as ThreeWebGLProgram, Material } from 'three'
import type { Pass } from 'three/addons/postprocessing/Pass.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { createSceneLook } from './scene-look'

const harness = vi.hoisted(() => ({
  composers: [] as Array<{
    passes: Pass[]
    render: ReturnType<typeof vi.fn>
    setSize: ReturnType<typeof vi.fn>
    setPixelRatio: ReturnType<typeof vi.fn>
    dispose: ReturnType<typeof vi.fn>
    target: WebGLRenderTarget
  }>,
  environments: [] as WebGLRenderTarget[],
  failAfterPass: 0,
  failEnvironment: false,
  reportEnvironmentShader: false,
}))

// Keep actual shader uniforms, AO/bloom targets and materials. Only GPU execution
// and environment-map generation require boundaries in jsdom.
vi.mock('three', async (original) => {
  const actual = await original<typeof import('three')>()
  return {
    ...actual,
    PMREMGenerator: class {
      constructor(private renderer: WebGLRenderer) {}
      fromScene() {
        if (harness.failEnvironment) {
          this.renderer.toneMapping = 0
          this.renderer.autoClear = false
          this.renderer.xr.enabled = true
          throw new Error('environment shader failed')
        }
        const target = new actual.WebGLRenderTarget(16, 16)
        harness.environments.push(target)
        if (harness.reportEnvironmentShader) {
          this.renderer.debug.onShaderError!(
            {} as WebGLRenderingContext,
            {} as ThreeWebGLProgram,
            {} as WebGLShader,
            {} as WebGLShader,
          )
        }
        return target
      }
      dispose = vi.fn()
    },
  }
})
vi.mock('three/addons/postprocessing/EffectComposer.js', () => ({
  EffectComposer: class {
    passes: Pass[] = []
    render = vi.fn()
    ratio = 1
    setSize = vi.fn((width: number, height: number) => {
      for (const pass of this.passes) pass.setSize(width * this.ratio, height * this.ratio)
    })
    setPixelRatio = vi.fn((ratio: number) => {
      this.ratio = ratio
    })
    dispose: ReturnType<typeof vi.fn>
    constructor(
      _renderer: WebGLRenderer,
      public target: WebGLRenderTarget,
    ) {
      this.dispose = vi.fn(() => target.dispose())
      harness.composers.push(this)
    }
    addPass(pass: Pass) {
      this.passes.push(pass)
      if (harness.failAfterPass === this.passes.length) throw new Error('pipeline setup failed')
    }
  },
}))

const looks: Array<ReturnType<typeof createSceneLook>> = []
const gl = {
  FRAMEBUFFER: 36160,
  FRAMEBUFFER_COMPLETE: 36053,
  RENDERBUFFER: 36161,
  RGBA16F: 34842,
  SAMPLES: 32937,
  checkFramebufferStatus: vi.fn(() => 36053),
  getInternalformatParameter: vi.fn(() => new Int32Array([4, 2, 1])),
}
const clearColor = new Color('#758994')
const renderer = {
  capabilities: { maxSamples: 4 },
  extensions: { has: vi.fn(() => true) },
  debug: { checkShaderErrors: true, onShaderError: null },
  autoClear: true,
  toneMapping: 4,
  xr: { enabled: false },
  getContext: () => gl,
  getActiveCubeFace: () => 0,
  getActiveMipmapLevel: () => 0,
  getClearColor: vi.fn((color: Color) => color.copy(clearColor)),
  getClearAlpha: vi.fn(() => 0.7),
  getRenderTarget: vi.fn(() => null),
  setRenderTarget: vi.fn(),
  setClearColor: vi.fn(),
  setClearAlpha: vi.fn(),
  clear: vi.fn(),
  render: vi.fn(),
} as unknown as WebGLRenderer
beforeEach(() => {
  harness.composers.length = 0
  harness.environments.length = 0
  harness.failAfterPass = 0
  harness.failEnvironment = false
  harness.reportEnvironmentShader = false
  renderer.autoClear = true
  renderer.toneMapping = 4
  renderer.xr.enabled = false
  vi.mocked(renderer.render).mockReset()
  vi.mocked(renderer.extensions.has).mockReturnValue(true)
  gl.checkFramebufferStatus.mockReturnValue(gl.FRAMEBUFFER_COMPLETE)
})
afterEach(() => {
  looks.splice(0).forEach((look) => look.dispose())
  vi.restoreAllMocks()
})
function create() {
  const scene = new Scene()
  const previous = new Texture()
  scene.environment = previous
  scene.environmentIntensity = 0.63
  const look = createSceneLook(renderer, scene, new PerspectiveCamera(30, 1, 0.1, 200))
  looks.push(look)
  return { look, scene, previous, composer: harness.composers[0] }
}

describe('miniature photography', () => {
  it('antialiases geometry once and keeps the full-screen photography buffers single-sampled', () => {
    const { look, composer, scene } = create()
    expect(composer.target.samples).toBe(0)
    expect(composer.target.depthBuffer).toBe(false)
    const beauty = composer.passes[0] as Pass & { colorTarget: WebGLRenderTarget }
    expect(beauty.colorTarget.samples).toBe(4)
    expect(beauty.colorTarget.depthBuffer).toBe(true)
    expect(beauty.needsSwap).toBe(false)
    look.setSize(1000, 700, 1.5)
    expect([beauty.colorTarget.width, beauty.colorTarget.height]).toEqual([1500, 1050])
    const read = new WebGLRenderTarget()
    const write = new WebGLRenderTarget()
    beauty.render(renderer, write, read, 0, false)
    expect(renderer.render).toHaveBeenNthCalledWith(1, scene, expect.any(PerspectiveCamera))
    expect(renderer.render).toHaveBeenCalledTimes(2)
    expect(renderer.setRenderTarget).toHaveBeenCalledWith(beauty.colorTarget)
    expect(renderer.setRenderTarget).toHaveBeenLastCalledWith(read)
    const disposal = vi.spyOn(beauty.colorTarget, 'dispose')
    look.dispose()
    expect(disposal).toHaveBeenCalledOnce()
    read.dispose()
    write.dispose()
  })

  it('resizes both lens passes and contact shadows for physical pixel dimensions', () => {
    const { look, composer } = create()
    look.setSize(1000, 700, 1.5)
    expect(composer.setSize).toHaveBeenLastCalledWith(1000, 700)
    expect(composer.setPixelRatio).toHaveBeenLastCalledWith(1.5)
    const ao = composer.passes.find((pass) => pass instanceof GTAOPass) as GTAOPass
    expect([ao.width, ao.height]).toEqual([1125, 788])
    const shaders = composer.passes.filter((pass) => pass instanceof ShaderPass) as ShaderPass[]
    for (const pass of shaders) expect(pass.uniforms.res.value.toArray()).toEqual([1500, 1050])
    expect(shaders[0].uniforms.dir.value.toArray()).toEqual([1, 0])
    expect(shaders[1].uniforms.dir.value.toArray()).toEqual([0, 1])
    expect(shaders[0].uniforms.amount.value).toBeCloseTo((18 * 1050) / 1080)
  })

  it('keeps film grain fixed for the same playback time and changes theme without advancing it', () => {
    const { look, composer, scene } = create()
    const grade = composer.passes.at(-1) as ShaderPass
    look.render(12.5)
    look.render(12.5)
    expect(grade.uniforms.time.value).toBe(12.5)
    look.setTheme(true)
    expect(grade.uniforms.time.value).toBe(12.5)
    expect(scene.environmentIntensity).toBeLessThan(0.42)
    look.render(13)
    expect(grade.uniforms.time.value).toBe(13)
    expect(composer.render).toHaveBeenCalledTimes(3)
  })

  it('releases every pass, AO material, target and environment once, restoring the host scene', () => {
    const { look, scene, previous, composer } = create()
    const passDisposals = composer.passes.map((pass) => vi.spyOn(pass, 'dispose'))
    const ao = composer.passes.find((pass) => pass instanceof GTAOPass) as GTAOPass
    const aoMaterial = vi.spyOn(ao.gtaoMaterial, 'dispose')
    const aoBlend = vi.spyOn(ao.blendMaterial, 'dispose')
    const bloom = composer.passes.find((pass) => pass instanceof UnrealBloomPass) as UnrealBloomPass
    const highPass = vi.spyOn(bloom.materialHighPassFilter, 'dispose')
    const environment = vi.spyOn(harness.environments[0], 'dispose')
    look.dispose()
    look.dispose()
    expect(passDisposals.every((spy) => spy.mock.calls.length === 1)).toBe(true)
    expect(aoMaterial).toHaveBeenCalledOnce()
    expect(aoBlend).toHaveBeenCalledOnce()
    expect(highPass).toHaveBeenCalledOnce()
    expect(environment).toHaveBeenCalledOnce()
    expect(composer.dispose).toHaveBeenCalledOnce()
    expect(scene.environment).toBe(previous)
    expect(scene.environmentIntensity).toBe(0.63)
    look.render(20)
    expect(composer.render).not.toHaveBeenCalled()
  })

  it('cleans an incomplete pipeline and restores the scene when initialization fails', () => {
    const scene = new Scene()
    const previous = new Texture()
    scene.environment = previous
    scene.environmentIntensity = 0.63
    harness.failAfterPass = 3
    const targetDisposal = vi.spyOn(WebGLRenderTarget.prototype, 'dispose')
    expect(() => createSceneLook(renderer, scene, new PerspectiveCamera())).toThrow(
      'pipeline setup failed',
    )
    expect(harness.composers[0].dispose).toHaveBeenCalledOnce()
    expect(targetDisposal).toHaveBeenCalled()
    expect(scene.environment).toBe(previous)
    expect(scene.environmentIntensity).toBe(0.63)
  })

  it('restores renderer state, override material and line visibility after a real AO pass fails', () => {
    const { look, scene, composer } = create()
    const visibleLine = new Line()
    const hiddenLine = new Line()
    hiddenLine.visible = false
    scene.add(visibleLine, hiddenLine)
    const previousMaterial = new MeshBasicMaterial()
    scene.overrideMaterial = previousMaterial
    const ao = composer.passes.find((pass) => pass instanceof GTAOPass) as GTAOPass
    vi.mocked(renderer.render).mockImplementation(() => {
      throw new Error('normal buffer failed')
    })
    composer.render.mockImplementation(() =>
      ao.render(renderer, new WebGLRenderTarget(), new WebGLRenderTarget(), 0, false),
    )
    expect(() => look.render(0)).toThrow('normal buffer failed')
    expect(scene.overrideMaterial).toBe(previousMaterial)
    expect(visibleLine.visible).toBe(true)
    expect(hiddenLine.visible).toBe(false)
    expect(renderer.autoClear).toBe(true)
    expect(renderer.setRenderTarget).toHaveBeenLastCalledWith(null, 0, 0)
    expect(renderer.setClearColor).toHaveBeenLastCalledWith(clearColor, 0.7)
    previousMaterial.dispose()
    visibleLine.geometry.dispose()
    hiddenLine.geometry.dispose()
    ;(visibleLine.material as Material).dispose()
    ;(hiddenLine.material as Material).dispose()
  })

  it('rejects unsupported float targets and incomplete framebuffers instead of presenting a blank scene', () => {
    vi.mocked(renderer.extensions.has).mockReturnValue(false)
    expect(() => create()).toThrow(/float/i)
    vi.mocked(renderer.extensions.has).mockReturnValue(true)
    const { look } = create()
    gl.checkFramebufferStatus.mockReturnValue(36054)
    expect(() => look.render(0)).toThrow(/framebuffer/i)
    expect(renderer.setRenderTarget).toHaveBeenLastCalledWith(null, 0, 0)
  })

  it('turns silent shader failures into a recoverable exception and restores the previous hook', () => {
    const previousHook = renderer.debug.onShaderError
    const { look, composer } = create()
    composer.render.mockImplementation(() =>
      renderer.debug.onShaderError!(
        gl as unknown as WebGLRenderingContext,
        {} as ThreeWebGLProgram,
        {} as WebGLShader,
        {} as WebGLShader,
      ),
    )
    expect(renderer.debug.onShaderError).not.toBe(previousHook)
    expect(() => look.render(0)).toThrow('Miniature shader compilation failed')
    look.dispose()
    expect(renderer.debug.onShaderError).toBe(previousHook)
  })

  it('restores renderer state when environment-map creation fails before a composer exists', () => {
    const previousHook = renderer.debug.onShaderError
    harness.failEnvironment = true
    expect(() => create()).toThrow('environment shader failed')
    expect(renderer.toneMapping).toBe(4)
    expect(renderer.autoClear).toBe(true)
    expect(renderer.xr.enabled).toBe(false)
    expect(renderer.setRenderTarget).toHaveBeenLastCalledWith(null, 0, 0)
    expect(renderer.debug.onShaderError).toBe(previousHook)
    expect(harness.composers).toHaveLength(0)
  })

  it('retains and releases the PMREM output when its shader reports a failure', () => {
    harness.reportEnvironmentShader = true
    const disposed: WebGLRenderTarget[] = []
    vi.spyOn(WebGLRenderTarget.prototype, 'dispose').mockImplementation(function (
      this: WebGLRenderTarget,
    ) {
      disposed.push(this)
    })
    expect(() => create()).toThrow('Environment shader compilation failed')
    expect(harness.environments).toHaveLength(1)
    expect(disposed.filter((target) => target === harness.environments[0])).toHaveLength(1)
    expect(harness.composers).toHaveLength(0)
  })
})
