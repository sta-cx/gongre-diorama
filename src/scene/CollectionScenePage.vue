<template>
  <div class="collection-scene-page">
    <header class="scene-heading">
      <div>
        <h1>供热小世界</h1>
        <p class="scene-description">热水在循环，生活慢下来。</p>
      </div>
      <button class="scene-theme" type="button" :aria-pressed="dark" :aria-label="dark ? '切换到日景' : '切换到夜景'" @click="toggleTheme">{{ dark ? '切换日景' : '切换夜景' }}</button>
    </header>

    <section
      ref="stage"
      class="scene-stage"
      :class="{ 'scene-idle': !controlsVisible, 'scene-keyboard': keyboardInput }"
      tabindex="-1"
      aria-label="微缩供热社区"
      @pointermove="onPointerMove"
      @pointerdown.capture="onPointerDown"
      @pointerover="onPointerOver"
      @pointerout="onPointerOut"
      @click.capture="onStageClick"
      @focusin="onFocusIn"
      @focusout="onFocusOut"
    >
      <CollectionSceneViewport
        :paused="paused"
        :speed="speed"
        :immersive="fullscreen"
        :controls-visible="controlsVisible"
        @state-change="sceneState = $event"
      />
      <footer
        class="scene-footer"
        :inert="!controlsVisible || undefined"
        :aria-hidden="!controlsVisible"
      >
        <div class="scene-controls">
          <button
            type="button"
            class="scene-playback"
            data-testid="scene-playback"
            :aria-label="paused ? '播放动画' : '暂停动画'"
            @click="paused = !paused"
          >
            <svg viewBox="0 0 20 20" width="16" height="16" fill="currentColor" aria-hidden="true">
              <path v-if="paused" d="M6 3.5v13l10-6.5z" />
              <path v-else d="M5 4h3.5v12H5zm6.5 0H15v12h-3.5z" />
            </svg>
            {{ paused ? '播放' : '暂停' }}
          </button>
          <div class="scene-speeds" role="group" aria-label="动画速度">
            <button
              v-for="option in SCENE_SPEEDS"
              :key="option"
              type="button"
              :data-speed="option"
              :aria-label="`${option} 倍速`"
              :aria-pressed="speed === option"
              @click="speed = option"
            >
              {{ option }}×
            </button>
          </div>
        </div>
        <button
          type="button"
          class="scene-fullscreen"
          :aria-label="fullscreen ? '退出全屏' : '全屏观赏'"
          :aria-pressed="fullscreen"
          :aria-disabled="fullscreenPending"
          :aria-busy="fullscreenPending"
          @click="toggleFullscreen"
        >
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path v-if="fullscreen" d="M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5" />
            <path v-else d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5" />
          </svg>
          {{ fullscreen ? '退出全屏' : '全屏观赏' }}
        </button>
        <p class="scene-fullscreen-message" role="status">{{ fullscreenMessage }}</p>
      </footer>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMediaQuery } from './use-media-query'
import { SCENE_SPEEDS, type SceneSpeed } from './types'
import CollectionSceneViewport from './CollectionSceneViewport.vue'

const dark = ref(document.documentElement.classList.contains('dark'))
function toggleTheme() {
  dark.value = !dark.value
  document.documentElement.classList.toggle('dark', dark.value)
}

const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
const paused = ref(reducedMotion.value)
const speed = ref<SceneSpeed>(1)
const stage = ref<HTMLElement | null>(null)
const fullscreen = ref(false)
const fullscreenPending = ref(false)
const fullscreenMessage = ref('')
const sceneState = ref<'loading' | 'ready' | 'failed'>('loading')
const idle = ref(false)
const keyboardInput = ref(false)
const toolbarHovered = ref(false)
const keyboardToolbarFocus = ref(false)
const canIdle = computed(
  () =>
    fullscreen.value &&
    sceneState.value === 'ready' &&
    !fullscreenPending.value &&
    !fullscreenMessage.value &&
    !toolbarHovered.value &&
    !keyboardToolbarFocus.value,
)
const controlsVisible = computed(() => !fullscreen.value || !idle.value || !canIdle.value)
const inertBackground = new Map<HTMLElement, boolean>()
const toolbarSelector = '.scene-controls, .scene-fullscreen, .scene-tools'
let idleTimer: ReturnType<typeof setTimeout> | undefined
let returnFocus: HTMLElement | null = null
let unmounted = false
let suppressWakeClick = false

function clearIdleTimer() {
  if (idleTimer !== undefined) clearTimeout(idleTimer)
  idleTimer = undefined
}

function revealControls() {
  clearIdleTimer()
  idle.value = false
  if (!canIdle.value || unmounted) return
  idleTimer = setTimeout(() => {
    idleTimer = undefined
    if (!canIdle.value || unmounted) return
    // Pointer focus must not be stranded inside an inert, invisible toolbar.
    if (isToolbarTarget(document.activeElement)) stage.value?.focus({ preventScroll: true })
    idle.value = true
  }, 2600)
}

function isToolbarTarget(target: EventTarget | null) {
  return target instanceof Element && !!target.closest(toolbarSelector)
}

function onPointerMove(event: PointerEvent) {
  // A touch drag is camera input; pointerdown already woke the controls.
  if (event.pointerType !== 'touch') revealControls()
}

function onPointerDown(event: PointerEvent) {
  const wasHidden = !controlsVisible.value
  keyboardInput.value = false
  keyboardToolbarFocus.value = false
  suppressWakeClick = wasHidden
  revealControls()
  if (wasHidden) {
    // Consume this gesture before newly revealed buttons can receive its click.
    event.preventDefault()
    event.stopPropagation()
  }
}

function onStageClick(event: MouseEvent) {
  if (!suppressWakeClick) return
  suppressWakeClick = false
  event.preventDefault()
  event.stopPropagation()
}

function onPointerOver(event: PointerEvent) {
  if (event.pointerType === 'touch' || !controlsVisible.value) return
  toolbarHovered.value = isToolbarTarget(event.target)
  if (toolbarHovered.value) revealControls()
}

function onPointerOut(event: PointerEvent) {
  if (event.pointerType === 'touch') return
  toolbarHovered.value = isToolbarTarget(event.relatedTarget)
  revealControls()
}

function onFocusIn(event: FocusEvent) {
  keyboardToolbarFocus.value = keyboardInput.value && isToolbarTarget(event.target)
  // Programmatic entry focus belongs to the stage and never pins controls open.
  if (keyboardToolbarFocus.value) revealControls()
}

function onFocusOut(event: FocusEvent) {
  const hadKeyboardFocus = keyboardToolbarFocus.value
  keyboardToolbarFocus.value = keyboardInput.value && isToolbarTarget(event.relatedTarget)
  if (hadKeyboardFocus) revealControls()
}

async function onKeydown(event: KeyboardEvent) {
  const wasHidden = !controlsVisible.value
  keyboardInput.value = true
  suppressWakeClick = false
  keyboardToolbarFocus.value = isToolbarTarget(event.target)
  revealControls()
  if (event.key === 'Escape') {
    exitOnEscape()
  } else if (event.key === 'Tab' && fullscreen.value) {
    const focusTargets = Array.from(
      stage.value?.querySelectorAll<HTMLElement>('canvas[tabindex="0"], button:not(:disabled)') ??
        [],
    )
    const first = focusTargets[0]
    const last = focusTargets.at(-1)
    const wraps = event.shiftKey
      ? document.activeElement === first
      : document.activeElement === last
    if (wasHidden || event.target === stage.value || wraps) {
      event.preventDefault()
      // Wake directly into the canvas without resetting the user's camera view.
      const target = event.shiftKey ? last : first
      await nextTick()
      if (!unmounted && fullscreen.value) target?.focus({ preventScroll: true })
    }
  }
}

watch(canIdle, revealControls)

function restoreBackground() {
  for (const [element, wasInert] of inertBackground) {
    if (!wasInert) element.removeAttribute('inert')
  }
  inertBackground.clear()
}

async function syncFullscreen() {
  const wasFullscreen = fullscreen.value
  fullscreen.value = document.fullscreenElement === stage.value
  if (fullscreen.value && !wasFullscreen) {
    // Native fullscreen is not a modal dialog. Make the surrounding app inert
    // so Tab cannot reach controls outside the visible scene.
    for (
      let branch = stage.value;
      branch && branch !== document.body;
      branch = branch.parentElement
    ) {
      for (const sibling of branch.parentElement?.children ?? []) {
        if (sibling instanceof HTMLElement && sibling !== branch && !inertBackground.has(sibling)) {
          inertBackground.set(sibling, sibling.hasAttribute('inert'))
          sibling.setAttribute('inert', '')
        }
      }
    }
    toolbarHovered.value = false
    keyboardToolbarFocus.value = false
    stage.value?.focus({ preventScroll: true })
    revealControls()
  } else if (wasFullscreen) {
    // Duplicate fullscreenchange events must not run exit cleanup while active.
    if (fullscreen.value) return
    clearIdleTimer()
    idle.value = false
    toolbarHovered.value = false
    keyboardToolbarFocus.value = false
    suppressWakeClick = false
    restoreBackground()
    fullscreenMessage.value = ''
    const target = returnFocus
    returnFocus = null
    // The idle footer is still inert until Vue commits the exit state.
    await nextTick()
    if (!unmounted && !document.fullscreenElement && target?.isConnected) {
      target.focus({ preventScroll: true })
    }
  }
}

async function toggleFullscreen() {
  const target = stage.value
  if (!target || unmounted || fullscreenPending.value) return
  fullscreenMessage.value = ''
  if (!target.requestFullscreen || !document.exitFullscreen) {
    fullscreenMessage.value = '当前浏览器暂不支持全屏观赏。'
    return
  }
  fullscreenPending.value = true
  try {
    if (document.fullscreenElement === target) {
      await document.exitFullscreen()
    } else {
      returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
      await target.requestFullscreen({ navigationUI: 'hide' })
      // A route change may finish before the browser resolves the request.
      if (unmounted && document.fullscreenElement === target) await document.exitFullscreen()
    }
  } catch {
    if (!unmounted) {
      fullscreenMessage.value = fullscreen.value
        ? '暂时无法退出全屏，请按 Esc 退出。'
        : '全屏暂未打开，请再试一次。'
    }
  } finally {
    if (!unmounted) fullscreenPending.value = false
  }
}

function exitOnEscape() {
  if (stage.value && document.fullscreenElement === stage.value) void toggleFullscreen()
}

onMounted(() => {
  document.addEventListener('fullscreenchange', syncFullscreen)
  // Capture keyboard entry from outside the stage and Escape even after focus loss.
  document.addEventListener('keydown', onKeydown, true)
})
onBeforeUnmount(() => {
  unmounted = true
  clearIdleTimer()
  document.removeEventListener('fullscreenchange', syncFullscreen)
  document.removeEventListener('keydown', onKeydown, true)
  restoreBackground()
  if (returnFocus?.isConnected && !stage.value?.contains(returnFocus)) {
    returnFocus.focus({ preventScroll: true })
  }
  returnFocus = null
  if (stage.value && document.fullscreenElement === stage.value) {
    void document.exitFullscreen().catch(() => {
      // The browser may already be exiting as the fullscreen node is removed.
    })
  }
})

// A new reduced-motion preference pauses playback; an explicit play still works.
watch(reducedMotion, (reduce) => {
  if (reduce) paused.value = true
})
</script>

<style scoped>
.collection-scene-page {
  --scene-ground: #e8e3d8;
  --scene-ink: #343d37;
  --scene-muted: #59635d;
  --scene-control: rgb(255 253 248 / 92%);
  --scene-control-hover: #fffdf8;
  --scene-line: rgb(52 61 55 / 15%);
  --scene-selected: #343d37;
  --scene-selected-ink: #fffdf8;

  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--space-4);
  width: 100%;
  min-width: 0;
}

html.dark .collection-scene-page {
  --scene-ground: #151c26;
  --scene-ink: #e1e8e3;
  --scene-muted: #b1bdbb;
  --scene-control: rgb(28 38 49 / 94%);
  --scene-control-hover: #2b3844;
  --scene-line: rgb(219 231 224 / 17%);
  --scene-selected: #d8e1d9;
  --scene-selected-ink: #202d27;
}

.scene-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
}

.scene-heading h1 {
  margin: 0;
  color: var(--color-text-primary);
  font-size: var(--font-size-xl);
  font-weight: var(--font-weight-medium);
  letter-spacing: 0.04em;
  line-height: 1.4;
}

.scene-description {
  margin: 6px 0 0;
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
  line-height: 1.6;
}

.scene-back {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--space-2);
  min-height: 44px;
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
  text-decoration: none;
}

.scene-back:hover {
  text-decoration: underline;
}

.scene-stage {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: max(560px, calc(100svh - 208px));
  overflow: hidden;
  isolation: isolate;
  border-radius: 16px;
  background: var(--scene-ground);
}

.scene-stage :deep(.scene-viewport) {
  flex: 1;
  min-height: inherit;
}

.scene-stage:fullscreen {
  width: 100%;
  height: 100%;
  min-height: 0;
  border-radius: 0;
}

.scene-stage:fullscreen :deep(.scene-viewport) {
  min-height: 0;
}

.scene-stage.scene-keyboard:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: -4px;
}

.scene-stage:not(.scene-keyboard):focus,
.scene-stage:not(.scene-keyboard) :deep(canvas:focus-visible),
.scene-stage.scene-idle:focus,
.scene-stage.scene-idle :deep(canvas:focus-visible) {
  outline: none;
}

.scene-stage.scene-idle,
.scene-stage.scene-idle :deep(*) {
  cursor: none;
}

.scene-footer {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: var(--space-3);
  padding: 48px 24px max(20px, env(safe-area-inset-bottom));
  background: linear-gradient(
    180deg,
    transparent,
    color-mix(in srgb, var(--scene-ground) 88%, transparent) 60%,
    var(--scene-ground)
  );
  pointer-events: none;
  opacity: 1;
  visibility: visible;
  transition:
    opacity 240ms ease,
    visibility 0s;
}

.scene-footer > * {
  pointer-events: auto;
}

.scene-idle .scene-footer {
  opacity: 0;
  visibility: hidden;
  transition-delay: 0s, 240ms;
}

.scene-idle .scene-footer > * {
  pointer-events: none;
}

.scene-controls {
  display: flex;
  grid-column: 2;
  align-items: center;
  gap: var(--space-2);
  padding: 4px;
  border: 1px solid var(--scene-line);
  border-radius: var(--radius-full);
  background: var(--scene-control);
}

.scene-controls button,
.scene-fullscreen {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  min-width: 44px;
  min-height: 44px;
  padding: var(--space-2) var(--space-3);
  border: 0;
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--scene-ink);
  font: inherit;
  font-size: var(--font-size-sm);
  cursor: pointer;
  transition: background-color 140ms ease;
}

.scene-controls button:hover,
.scene-fullscreen:hover {
  background: var(--scene-control-hover);
}

.scene-controls .scene-playback {
  min-width: 80px;
  background: var(--scene-selected);
  color: var(--scene-selected-ink);
}

.scene-controls .scene-playback:hover {
  background: color-mix(in srgb, var(--scene-selected) 85%, var(--scene-muted));
}

.scene-controls button:focus-visible,
.scene-fullscreen:focus-visible,
.scene-back:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.scene-speeds {
  display: flex;
  gap: 2px;
}

.scene-speeds button[aria-pressed='true'] {
  background: color-mix(in srgb, var(--scene-ink) 11%, transparent);
  font-weight: var(--font-weight-medium);
}

.scene-fullscreen {
  grid-column: 3;
  justify-self: end;
  border: 1px solid var(--scene-line);
  background: var(--scene-control);
  white-space: nowrap;
}

.scene-fullscreen[aria-disabled='true'] {
  cursor: progress;
}

.scene-fullscreen-message {
  position: absolute;
  right: 24px;
  bottom: calc(100% - 28px);
  max-width: min(28em, calc(100% - 48px));
  margin: 0;
  border-radius: var(--radius-md);
  background: var(--scene-control);
  color: var(--scene-ink);
  font-size: var(--font-size-sm);
  line-height: 1.6;
}

.scene-fullscreen-message:not(:empty) {
  padding: var(--space-2) var(--space-3);
}

@media (width <= 1100px) {
  .scene-footer {
    grid-template-columns: 1fr auto;
  }

  .scene-controls {
    justify-self: start;
    grid-column: 1;
    grid-row: 1;
  }

  .scene-fullscreen {
    grid-column: 2;
    grid-row: 1;
  }
}

@media (width <= 767px) {
  .scene-heading {
    align-items: flex-start;
    flex-wrap: wrap;
    gap: var(--space-1);
  }

  .scene-back {
    margin-left: auto;
  }

  .scene-stage {
    min-height: max(480px, 64svh);
    border-radius: 12px;
  }

  .scene-footer {
    gap: var(--space-3) var(--space-2);
    padding: 44px 12px max(16px, env(safe-area-inset-bottom));
  }

  .scene-controls {
    justify-content: space-between;
    justify-self: stretch;
    grid-column: 1 / -1;
    width: 100%;
  }

  .scene-fullscreen {
    grid-row: 2;
    padding-inline: var(--space-2);
  }

  .scene-fullscreen-message {
    right: 12px;
    max-width: calc(100% - 24px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .scene-footer,
  .scene-controls button,
  .scene-fullscreen {
    transition: none;
  }
}
</style>
