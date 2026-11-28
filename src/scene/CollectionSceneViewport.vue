<template>
  <div class="scene-viewport" :aria-busy="state === 'loading'">
    <div ref="host" class="scene-host" />
    <div
      class="scene-tools"
      :class="{ 'scene-tools-hidden': !controlsVisible }"
      :inert="!controlsVisible || undefined"
      :aria-hidden="!controlsVisible"
    >
      <span v-if="state === 'ready'" class="scene-hint"
        >拖动或方向键旋转 · 滚轮、双指或 +/− 缩放</span
      >
      <button type="button" class="scene-button" :disabled="state !== 'ready'" @click="resetView">
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          aria-hidden="true"
        >
          <path d="M4 10a8 8 0 1 1 1 7M4 4v6h6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        复位视角
      </button>
    </div>
    <div v-if="state !== 'ready'" class="scene-message" role="status" aria-live="polite">
      <svg
        viewBox="0 0 48 48"
        width="48"
        height="48"
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
        aria-hidden="true"
      >
        <path
          d="m24 5 17 10v19L24 44 7 34V15L24 5Zm0 0v19m17-9L24 24 7 15m17 9v20"
          stroke-linejoin="round"
        />
      </svg>
      <p>
        {{ state === 'failed' ? '小世界暂时无法展开，稍后再试试。' : '正在加载小世界…' }}
      </p>
      <button v-if="state === 'failed'" type="button" class="scene-button" @click="initialize">
        重试 3D
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { SceneSpeed } from './types'
import type { SceneWorld } from './scene-world'

const props = withDefaults(
  defineProps<{
    paused: boolean
    speed: SceneSpeed
    immersive?: boolean
    controlsVisible?: boolean
  }>(),
  { immersive: false, controlsVisible: true },
)
const emit = defineEmits<{
  'state-change': [state: 'loading' | 'ready' | 'failed']
}>()
const host = ref<HTMLElement | null>(null)
const state = ref<'loading' | 'ready' | 'failed'>('loading')
let world: SceneWorld | null = null
let loadWorld: (() => Promise<typeof import('./scene-world')>) | null = null
let worldModule: Promise<typeof import('./scene-world')> | null = null
let unmounted = false
let generation = 0

watch(state, (value) => emit('state-change', value), { immediate: true })

function release() {
  const previous = world
  world = null
  previous?.dispose()
}

function unavailable() {
  if (unmounted) return
  generation++
  release()
  state.value = 'failed'
}

async function initialize() {
  if (unmounted || !loadWorld) return
  const retryHadFocus =
    state.value === 'failed' &&
    !!host.value?.parentElement?.querySelector('.scene-message')?.contains(document.activeElement)
  const current = ++generation
  state.value = 'loading'
  release()
  try {
    // An error/retry can overlap a pending import. Share that import while the
    // generation check below decides which attempt may create the world.
    const { createSceneWorld } = await (worldModule ??= loadWorld())
    if (unmounted || current !== generation || !host.value) return
    const created = createSceneWorld(host.value)
    if (unmounted || current !== generation) {
      created.dispose()
      return
    }
    world = created
    world.setImmersive(props.immersive ?? false)
    world.setPlayback(props.paused, props.speed)
    if (!unmounted && current === generation) {
      state.value = 'ready'
      if (retryHadFocus) {
        await nextTick()
        if (!unmounted && current === generation) focusCanvas()
      }
    }
  } catch {
    worldModule = null
    if (!unmounted && current === generation) unavailable()
  }
}

function resetView() {
  try {
    world?.reset()
    focusCanvas()
  } catch {
    unavailable()
  }
}

function focusCanvas() {
  host.value?.querySelector('canvas')?.focus({ preventScroll: true })
}

watch(
  () => props.immersive,
  () => {
    try {
      world?.setImmersive(props.immersive ?? false)
    } catch {
      unavailable()
    }
  },
)

watch(
  () => [props.paused, props.speed] as const,
  ([paused, speed]) => {
    try {
      world?.setPlayback(paused, speed)
    } catch {
      unavailable()
    }
  },
)

onMounted(() => {
  host.value?.addEventListener('collection-scene-error', unavailable)
  // Both Three.js and OrbitControls stay out of the business page's initial chunk.
  loadWorld = () => import('./scene-world')
  void initialize()
})

onBeforeUnmount(() => {
  unmounted = true
  generation++
  loadWorld = null
  worldModule = null
  host.value?.removeEventListener('collection-scene-error', unavailable)
  release()
})
</script>

<style scoped>
.scene-viewport {
  position: relative;
  min-width: 0;
  min-height: 480px;
  overflow: hidden;
  background: var(--scene-ground, var(--color-bg));
}

.scene-host {
  position: absolute;
  inset: 0;
}

.scene-host :deep(canvas:focus-visible) {
  outline: 3px solid var(--color-focus-ring);
  outline-offset: -6px;
}

.scene-host :deep(canvas) {
  display: block;
  cursor: grab;
}

.scene-tools {
  position: absolute;
  top: max(20px, env(safe-area-inset-top));
  right: max(24px, env(safe-area-inset-right));
  left: max(24px, env(safe-area-inset-left));
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-3);
  pointer-events: none;
  opacity: 1;
  visibility: visible;
  transition:
    opacity 240ms ease,
    visibility 240ms;
}

.scene-tools-hidden {
  opacity: 0;
  visibility: hidden;
}

.scene-tools-hidden :deep(*) {
  pointer-events: none;
}

.scene-hint {
  margin-right: auto;
  padding: 6px var(--space-3);
  color: var(--scene-muted, var(--color-text-secondary));
  font-size: var(--font-size-xs);
  line-height: 1.5;
  border-radius: var(--radius-full);
  background: var(--scene-control, var(--color-surface));
}

.scene-button {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  min-width: 44px;
  min-height: 44px;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--scene-line, var(--color-border-strong));
  border-radius: var(--radius-full);
  background: var(--scene-control, var(--color-surface));
  color: var(--scene-ink, var(--color-text-primary));
  font: inherit;
  font-size: var(--font-size-sm);
  cursor: pointer;
  pointer-events: auto;
  transition: background-color 140ms ease;
}

.scene-button:hover:enabled {
  background: var(--scene-control-hover, var(--color-surface-hover));
}

.scene-button:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.scene-button:disabled {
  color: var(--scene-muted, var(--color-text-secondary));
  cursor: default;
  opacity: 0.6;
}

.scene-message {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  padding: var(--space-8);
  color: var(--scene-muted, var(--color-text-secondary));
  text-align: center;
}

.scene-message p {
  max-width: 26em;
  margin: 0;
  font-size: var(--font-size-sm);
  line-height: 1.6;
}

@media (width <= 767px) {
  .scene-tools {
    top: max(12px, env(safe-area-inset-top));
    right: max(12px, env(safe-area-inset-right));
    left: max(12px, env(safe-area-inset-left));
  }

  .scene-hint {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .scene-tools,
  .scene-button {
    transition: none;
  }
}
</style>
