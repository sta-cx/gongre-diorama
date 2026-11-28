/*! @license
 * Copyright (c) 2026 Air Supply Technologies Inc. (airsup.ai).
 * Photographic pipeline adapted from AirsupHQ/factory-skill runtime/look.js (MIT).
 * See licenses/factory-skill-MIT.txt for the upstream license.
 */
import { Color, HalfFloatType, PMREMGenerator, Vector2, Vector3, WebGLRenderTarget } from 'three'
import type { Camera, Object3D, Scene, WebGLRenderer } from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import type { Pass } from 'three/addons/postprocessing/Pass.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { CopyShader } from 'three/addons/shaders/CopyShader.js'

export interface SceneLook {
  render(elapsed: number): void
  setSize(width: number, height: number, pixelRatio: number): void
  setTheme(dark: boolean): void
  dispose(): void
}

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`

// Separable blur whose radius follows the distance from a tilted band of focus.
// The edge-aware gather protects the sharp centre from blurred foreground
// colours, so small equipment remains readable inside the focus band.
const TILT = {
  uniforms: {
    tDiffuse: { value: null },
    dir: { value: new Vector2(1, 0) },
    res: { value: new Vector2(1, 1) },
    focusY: { value: 0.46 },
    band: { value: 0.07 },
    amount: { value: 20 },
    tilt: { value: 0.0 },
    power: { value: 1.25 },
  },
  vertexShader: VERT,
  fragmentShader: `
      uniform sampler2D tDiffuse; uniform vec2 dir, res; uniform float focusY, band, amount, tilt, power;
      varying vec2 vUv;
      float coc(vec2 uv){
        float y = uv.y + (uv.x - 0.5) * tilt;
        float d = abs(y - focusY);
        float k = clamp((d - band) / max(0.05, 0.62 - band), 0.0, 1.0);
        return pow(k, power) * amount;
      }
      void main(){
        float c = coc(vUv);
        if (c < 0.35) { gl_FragColor = texture2D(tDiffuse, vUv); return; }
        vec4 sum = vec4(0.0); float ws = 0.0;
        for (int i = -14; i <= 14; i++) {
          float x = float(i) / 14.0;
          vec2 uv = vUv + dir * x * c / res;
          // gather only from samples at least as blurred, so sharp edges do not bleed outward
          float w = exp(-x * x * 2.2) * clamp(coc(uv) / max(c, 1e-3) * 1.5, 0.15, 1.0);
          sum += texture2D(tDiffuse, uv) * w; ws += w;
        }
        gl_FragColor = sum / ws;
      }`,
}

const GRADE = {
  uniforms: {
    tDiffuse: { value: null },
    res: { value: new Vector2(1, 1) },
    time: { value: 0 },
    sat: { value: 1.32 },
    contrast: { value: 1.14 },
    warm: { value: new Vector3(1.02, 1.0, 0.965) },
    lift: { value: 0.0 },
    vig: { value: 0.38 },
    grain: { value: 0.018 },
  },
  vertexShader: VERT,
  fragmentShader: `
      uniform sampler2D tDiffuse; uniform vec2 res; uniform float time, sat, contrast, lift, vig, grain; uniform vec3 warm;
      varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec3 c = texture2D(tDiffuse, vUv).rgb;
        c = c * warm;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, sat);
        c = (c - 0.5) * contrast + 0.5 + lift * (1.0 - c);
        vec2 q = (vUv - 0.5) * vec2(res.x / res.y, 1.0);
        c *= 1.0 - vig * smoothstep(0.35, 1.05, length(q));
        c += (h(vUv * res + fract(time) * 91.7) - 0.5) * grain;
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
      }`,
}

// Resolve multisampling once on actual geometry. Composer ping-pong targets
// contain full-screen images, where multisampling repeats the same samples and
// incurs a resolve for every AO, blur, bloom and grading pass.
class AntialiasedScenePass extends RenderPass {
  readonly colorTarget: WebGLRenderTarget
  private readonly copyPass: ShaderPass

  constructor(scene: Scene, camera: Camera, samples: number) {
    super(scene, camera)
    this.colorTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples })
    this.copyPass = new ShaderPass(CopyShader)
  }

  override setSize(width: number, height: number) {
    this.colorTarget.setSize(width, height)
  }

  override render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ) {
    super.render(renderer, writeBuffer, this.colorTarget, deltaTime, maskActive)
    this.copyPass.render(renderer, readBuffer, this.colorTarget, deltaTime, maskActive)
  }

  override dispose() {
    this.copyPass.dispose()
    this.colorTarget.dispose()
    super.dispose()
  }
}

/** Uses the same camera and local geometry as the scene; it never owns the renderer. */
export function createSceneLook(renderer: WebGLRenderer, scene: Scene, camera: Camera): SceneLook {
  const passes: Pass[] = []
  const originalEnvironment = scene.environment
  const originalEnvironmentIntensity = scene.environmentIntensity
  const originalShaderError = renderer.debug.onShaderError
  const originalShaderCheck = renderer.debug.checkShaderErrors
  let creatingEnvironment = false
  let environmentShaderFailed = false
  const shaderError = () => {
    if (creatingEnvironment) environmentShaderFailed = true
    else throw new Error('Miniature shader compilation failed')
  }
  const clearColor = new Color()
  const visibility = new Map<Object3D, boolean>()
  let environment: WebGLRenderTarget | undefined
  let target: WebGLRenderTarget | undefined
  let composer: EffectComposer | undefined
  let generator: PMREMGenerator | undefined
  let room: RoomEnvironment | undefined
  let disposed = false
  let width = 1
  let height = 1
  let ratio = 1
  let validateTargets = true
  let ao: GTAOPass
  let beauty: AntialiasedScenePass
  let bloom: UnrealBloomPass
  let horizontal: ShaderPass
  let vertical: ShaderPass
  let grade: ShaderPass

  // Three's addon passes and PMREM mutate shared state without finally blocks.
  // Restore it even if a GPU allocation or shader fails, so the standard lens
  // can use the original model, materials and framebuffer afterwards.
  function restoreAfter<T>(action: () => T): T {
    const previousMaterial = scene.overrideMaterial
    const previousTarget = renderer.getRenderTarget()
    const previousFace = renderer.getActiveCubeFace()
    const previousMip = renderer.getActiveMipmapLevel()
    const previousAutoClear = renderer.autoClear
    const previousToneMapping = renderer.toneMapping
    const previousXr = renderer.xr.enabled
    const previousAlpha = renderer.getClearAlpha()
    renderer.getClearColor(clearColor)
    scene.traverse((object) => {
      if ('isLine' in object || 'isPoints' in object || 'isLine2' in object)
        visibility.set(object, object.visible)
    })
    try {
      return action()
    } finally {
      scene.overrideMaterial = previousMaterial
      for (const [object, wasVisible] of visibility) object.visible = wasVisible
      visibility.clear()
      renderer.autoClear = previousAutoClear
      renderer.toneMapping = previousToneMapping
      renderer.xr.enabled = previousXr
      renderer.setClearColor(clearColor, previousAlpha)
      renderer.setRenderTarget(previousTarget, previousFace, previousMip)
    }
  }

  function add<T extends Pass>(pass: T): T {
    passes.push(pass)
    composer!.addPass(pass)
    return pass
  }
  function dispose() {
    if (disposed) return
    disposed = true
    for (const pass of passes) {
      // Three r185's GTAOPass.dispose omits these two owned materials.
      if (pass instanceof GTAOPass) {
        pass.gtaoMaterial.dispose()
        pass.blendMaterial.dispose()
      }
      if (pass instanceof UnrealBloomPass) pass.materialHighPassFilter.dispose()
      pass.dispose()
    }
    passes.length = 0
    visibility.clear()
    if (composer) composer.dispose()
    else target?.dispose()
    if (scene.environment === environment?.texture) {
      scene.environment = originalEnvironment
      scene.environmentIntensity = originalEnvironmentIntensity
    }
    environment?.dispose()
    generator?.dispose()
    generator = undefined
    room?.dispose()
    room = undefined
    if (renderer.debug.onShaderError === shaderError) {
      renderer.debug.onShaderError = originalShaderError
      renderer.debug.checkShaderErrors = originalShaderCheck
    }
  }
  function setSize(nextWidth: number, nextHeight: number, pixelRatio: number) {
    if (disposed) return
    width = Math.max(1, nextWidth)
    height = Math.max(1, nextHeight)
    ratio = Math.max(0.5, pixelRatio)
    const blur = width < 600 ? 13 : 18
    composer!.setPixelRatio(ratio)
    composer!.setSize(width, height)
    // AO retains full scene composition but computes the contact field at a
    // lower resolution; the Poisson denoiser reconstructs smooth local shadows.
    ao.setSize(Math.round(width * ratio * 0.75), Math.round(height * ratio * 0.75))
    for (const pass of [horizontal, vertical]) {
      pass.uniforms.res.value.set(width * ratio, height * ratio)
      pass.uniforms.amount.value = (blur * height * ratio) / 1080
    }
    grade.uniforms.res.value.set(width * ratio, height * ratio)
    validateTargets = true
  }
  function setTheme(dark: boolean) {
    if (disposed) return
    scene.environmentIntensity = dark ? 0.28 : 0.42
    grade.uniforms.sat.value = dark ? 1.14 : 1.25
    grade.uniforms.contrast.value = dark ? 1.08 : 1.13
    grade.uniforms.warm.value.set(dark ? 0.97 : 1.025, 1, dark ? 1.035 : 0.97)
    grade.uniforms.vig.value = dark ? 0.26 : 0.22
    grade.uniforms.grain.value = 0.011
    bloom.strength = dark ? 0.28 : 0.16
    ao.blendIntensity = dark ? 0.85 : 1
    setSize(width, height, ratio)
  }
  try {
    if (
      !renderer.extensions.has('EXT_color_buffer_float') &&
      !renderer.extensions.has('EXT_color_buffer_half_float')
    )
      throw new Error('Floating-point color buffers are unavailable')
    renderer.debug.checkShaderErrors = true
    renderer.debug.onShaderError = shaderError
    generator = new PMREMGenerator(renderer)
    room = new RoomEnvironment()
    creatingEnvironment = true
    try {
      // Let PMREM return its owned output before reporting shader failure;
      // throwing inside fromScene loses that otherwise inaccessible allocation.
      environment = restoreAfter(() => generator!.fromScene(room!, 0.04))
    } finally {
      creatingEnvironment = false
    }
    if (environmentShaderFailed) throw new Error('Environment shader compilation failed')
    scene.environment = environment.texture
    scene.environmentIntensity = 0.42
    room.dispose()
    room = undefined
    generator.dispose()
    generator = undefined
    const gl = renderer.getContext() as WebGL2RenderingContext
    const supportedSamples = gl.getInternalformatParameter(
      gl.RENDERBUFFER,
      gl.RGBA16F,
      gl.SAMPLES,
    ) as Int32Array
    const samples = Math.max(
      0,
      ...Array.from(supportedSamples).filter(
        (value) => value <= 4 && value <= renderer.capabilities.maxSamples,
      ),
    )
    target = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      samples: 0,
      depthBuffer: false,
    })
    composer = new EffectComposer(renderer, target)
    beauty = add(new AntialiasedScenePass(scene, camera, samples))
    ao = add(new GTAOPass(scene, camera, 1, 1))
    ao.updateGtaoMaterial({
      radius: 0.9,
      distanceExponent: 1.6,
      thickness: 1.1,
      scale: 1.15,
      samples: 12,
      distanceFallOff: 1,
    })
    ao.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 5,
      rings: 2,
      samples: 12,
    })
    bloom = add(new UnrealBloomPass(new Vector2(1, 1), 0.16, 0.45, 2.6))
    add(new OutputPass())
    horizontal = add(new ShaderPass(TILT))
    vertical = add(new ShaderPass(TILT))
    vertical.uniforms.dir.value.set(0, 1)
    for (const pass of [horizontal, vertical]) {
      pass.uniforms.focusY.value = 0.49
      pass.uniforms.band.value = 0.115
      pass.uniforms.tilt.value = 0.04
    }
    grade = add(new ShaderPass(GRADE))
    setTheme(false)
    return {
      render(elapsed) {
        if (disposed) return
        // A stationary grain seed while paused keeps the entire photograph still.
        grade.uniforms.time.value = elapsed
        restoreAfter(() => {
          if (validateTargets) {
            // Extension availability alone does not prove that this GPU can
            // allocate every attachment at the requested dimensions.
            const normalTarget = (ao as GTAOPass & { normalRenderTarget: WebGLRenderTarget })
              .normalRenderTarget
            for (const buffer of [
              beauty.colorTarget,
              composer!.renderTarget1,
              composer!.renderTarget2,
              normalTarget,
              ao.gtaoRenderTarget,
              ao.pdRenderTarget,
              bloom.renderTargetBright,
              ...bloom.renderTargetsHorizontal,
              ...bloom.renderTargetsVertical,
            ]) {
              renderer.setRenderTarget(buffer)
              if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
                throw new Error('Miniature framebuffer allocation failed')
            }
            validateTargets = false
          }
          composer!.render(0)
        })
      },
      setSize,
      setTheme,
      dispose,
    }
  } catch (error) {
    dispose()
    throw error
  }
}
