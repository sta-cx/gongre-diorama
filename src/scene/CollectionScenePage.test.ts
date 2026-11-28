import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import CollectionScenePage from './CollectionScenePage.vue'
import CollectionSceneViewport from './CollectionSceneViewport.vue'

vi.mock('./CollectionSceneViewport.vue', () => ({
  default: {
    template:
      '<div class="viewport-stub"><canvas tabindex="0" /><div class="scene-tools"><button class="reset-stub">复位视角</button></div></div>',
    props: ['paused', 'speed', 'immersive', 'controlsVisible'],
    emits: ['state-change'],
    mounted(this: { $emit: (event: string, state: string) => void }) {
      this.$emit('state-change', 'ready')
    },
  },
}))

let reduced = false
let listener: ((event: { matches: boolean }) => void) | undefined
const removeListener = vi.fn()
const wrappers: Array<ReturnType<typeof mount>> = []
const containers: HTMLElement[] = []
let fullscreenElement: Element | null = null
const fullscreenDescriptors = new Map(
  ['fullscreenElement', 'exitFullscreen'].map((key) => [
    key,
    Object.getOwnPropertyDescriptor(document, key),
  ]),
)
function changeFullscreen(element: Element | null) {
  fullscreenElement = element
  document.dispatchEvent(new Event('fullscreenchange'))
}
const requestFullscreen = vi.fn(async function (this: HTMLElement) {
  changeFullscreen(this)
})
const exitFullscreen = vi.fn(async () => changeFullscreen(null))

function mountPage() {
  const container = document.createElement('div')
  document.body.append(container)
  containers.push(container)
  const wrapper = mount(CollectionScenePage, {
    attachTo: container,
    global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
  })
  Object.defineProperty(wrapper.get('.scene-stage').element, 'requestFullscreen', {
    configurable: true,
    value: requestFullscreen,
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  reduced = false
  listener = undefined
  removeListener.mockClear()
  fullscreenElement = null
  requestFullscreen.mockClear()
  exitFullscreen.mockClear()
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => fullscreenElement,
  })
  Object.defineProperty(document, 'exitFullscreen', {
    configurable: true,
    value: exitFullscreen,
  })
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      get matches() {
        return reduced
      },
      addEventListener: (_: string, callback: typeof listener) => {
        listener = callback
      },
      removeEventListener: removeListener,
    })),
  )
})
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  containers.splice(0).forEach((container) => container.remove())
  for (const [key, descriptor] of fullscreenDescriptors) {
    if (descriptor) Object.defineProperty(document, key, descriptor)
    else Reflect.deleteProperty(document, key)
  }
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('ambient heating community', () => {
  it('opens without business stores, queries, or monitoring permissions', () => {
    const wrapper = mountPage()
    expect(wrapper.get('h1').text()).toBe('供热小世界')
    expect(wrapper.getComponent(CollectionSceneViewport).props()).toMatchObject({
      paused: false,
      speed: 1,
    })
    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.find('.scene-device-list').exists()).toBe(false)
  })

  it('pauses, resumes and changes animation speed locally', async () => {
    const wrapper = mountPage()
    const viewport = wrapper.getComponent(CollectionSceneViewport)
    const playback = wrapper.get('[data-testid="scene-playback"]')
    expect(playback.attributes('aria-label')).toBe('暂停动画')
    await playback.trigger('click')
    expect(viewport.props('paused')).toBe(true)
    expect(playback.attributes('aria-label')).toBe('播放动画')
    await wrapper.get('[data-speed="0.5"]').trigger('click')
    expect(viewport.props()).toMatchObject({ paused: true, speed: 0.5 })
    await wrapper.get('[data-speed="2"]').trigger('click')
    expect(viewport.props('speed')).toBe(2)
    expect(wrapper.get('[data-speed="2"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('[data-speed="1"]').attributes('aria-pressed')).toBe('false')
    await playback.trigger('click')
    expect(viewport.props('paused')).toBe(false)
  })

  it('starts paused for reduced motion, while allowing explicit playback', async () => {
    reduced = true
    const wrapper = mountPage()
    expect(wrapper.getComponent(CollectionSceneViewport).props('paused')).toBe(true)
    await wrapper.get('[data-testid="scene-playback"]').trigger('click')
    expect(wrapper.getComponent(CollectionSceneViewport).props('paused')).toBe(false)
  })

  it('pauses when the motion preference changes and releases its subscription', async () => {
    const wrapper = mountPage()
    listener?.({ matches: true })
    await wrapper.vm.$nextTick()
    expect(wrapper.getComponent(CollectionSceneViewport).props('paused')).toBe(true)
    listener?.({ matches: false })
    await wrapper.vm.$nextTick()
    expect(wrapper.getComponent(CollectionSceneViewport).props('paused')).toBe(true)
    wrapper.unmount()
    wrappers.splice(wrappers.indexOf(wrapper), 1)
    expect(removeListener).toHaveBeenCalledWith('change', listener)
  })

  it('opens the complete stage in native fullscreen without changing playback', async () => {
    const wrapper = mountPage()
    const button = wrapper.get<HTMLButtonElement>('button[aria-label="全屏观赏"]')
    button.element.focus()
    await button.trigger('click')
    await flushPromises()
    expect(fullscreenElement).toBe(wrapper.get('.scene-stage').element)
    // Wallpaper entry parks focus on the stage so the entry button cannot pin the toolbar open.
    expect(wrapper.get('.scene-stage').element).toBe(document.activeElement)
    expect(requestFullscreen).toHaveBeenCalledWith({ navigationUI: 'hide' })
    expect(wrapper.get('button[aria-label="退出全屏"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.getComponent(CollectionSceneViewport).props()).toMatchObject({
      paused: false,
      speed: 1,
    })
    expect(wrapper.get('.scene-heading').attributes('inert')).toBeDefined()
  })

  it('restores focus and the original inert state when Escape exits native fullscreen', async () => {
    const wrapper = mountPage()
    const existingInert = document.createElement('div')
    existingInert.setAttribute('inert', '')
    const background = document.createElement('button')
    document.body.append(existingInert, background)
    containers.push(existingInert, background)
    const button = wrapper.get<HTMLButtonElement>('button[aria-label="全屏观赏"]')
    button.element.focus()
    await button.trigger('click')
    expect(background.hasAttribute('inert')).toBe(true)
    wrapper.get<HTMLButtonElement>('[data-testid="scene-playback"]').element.focus()
    changeFullscreen(null)
    await wrapper.vm.$nextTick()
    expect(document.activeElement).toBe(button.element)
    expect(button.attributes('aria-label')).toBe('全屏观赏')
    expect(background.hasAttribute('inert')).toBe(false)
    expect(wrapper.get('.scene-heading').attributes('inert')).toBeUndefined()
    expect(existingInert.hasAttribute('inert')).toBe(true)
  })

  it('restores focus only after the idle toolbar is no longer inert', async () => {
    const wrapper = mountPage()
    const button = wrapper.get<HTMLButtonElement>('.scene-fullscreen')
    button.element.focus()
    await button.trigger('click')
    await flushPromises()
    await vi.advanceTimersByTimeAsync(2600)
    expect(wrapper.get('.scene-footer').attributes('inert')).toBeDefined()
    const inertAtFocus: boolean[] = []
    vi.spyOn(button.element, 'focus').mockImplementation((options) => {
      const inert = !!button.element.closest('[inert]')
      inertAtFocus.push(inert)
      // jsdom does not enforce inert; emulate the browser's refusal to focus it.
      if (!inert) HTMLElement.prototype.focus.call(button.element, options)
    })

    changeFullscreen(null)
    await wrapper.vm.$nextTick()

    expect(inertAtFocus).toEqual([false])
    expect(document.activeElement).toBe(button.element)
  })

  it('does not steal focus when fullscreen reenters before exit rendering finishes', async () => {
    const wrapper = mountPage()
    const button = wrapper.get<HTMLButtonElement>('.scene-fullscreen')
    const stage = wrapper.get<HTMLElement>('.scene-stage').element
    button.element.focus()
    await button.trigger('click')
    await flushPromises()
    const focus = vi.spyOn(button.element, 'focus')

    changeFullscreen(null)
    changeFullscreen(stage)
    await wrapper.vm.$nextTick()

    expect(focus).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(stage)
  })

  it('does not restore stale focus after the exiting scene is unmounted', async () => {
    const wrapper = mountPage()
    const button = wrapper.get<HTMLButtonElement>('.scene-fullscreen')
    button.element.focus()
    await button.trigger('click')
    await flushPromises()
    const focus = vi.spyOn(button.element, 'focus')

    changeFullscreen(null)
    wrapper.unmount()
    wrappers.splice(wrappers.indexOf(wrapper), 1)
    await flushPromises()

    expect(focus).not.toHaveBeenCalled()
  })

  it('offers an explicit fullscreen exit and keeps controls usable inside it', async () => {
    const wrapper = mountPage()
    await wrapper.get('button[aria-label="全屏观赏"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="scene-playback"]').trigger('click')
    await wrapper.get('[data-speed="2"]').trigger('click')
    expect(wrapper.getComponent(CollectionSceneViewport).props()).toMatchObject({
      paused: true,
      speed: 2,
    })
    await wrapper.get('button[aria-label="退出全屏"]').trigger('click')
    await flushPromises()
    expect(exitFullscreen).toHaveBeenCalledOnce()
    expect(fullscreenElement).toBeNull()
    expect(wrapper.get('button[aria-label="全屏观赏"]').attributes('aria-pressed')).toBe('false')
  })

  it('handles Escape from a focused stage control even when the browser keeps fullscreen active', async () => {
    const wrapper = mountPage()
    const button = wrapper.get<HTMLButtonElement>('button[aria-label="全屏观赏"]')
    button.element.focus()
    await button.trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="scene-playback"]').trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(exitFullscreen).toHaveBeenCalledOnce()
    expect(fullscreenElement).toBeNull()
    expect(document.activeElement).toBe(button.element)
    await wrapper.get('[data-testid="scene-playback"]').trigger('keydown', { key: 'Escape' })
    expect(requestFullscreen).toHaveBeenCalledOnce()
  })

  it('announces denied fullscreen without blocking ordinary viewing or retry', async () => {
    requestFullscreen.mockRejectedValueOnce(new Error('permission denied'))
    const wrapper = mountPage()
    await wrapper.get('button[aria-label="全屏观赏"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('.scene-fullscreen-message').text()).toContain('再试一次')
    expect(wrapper.text()).not.toContain('permission denied')
    expect(wrapper.get('.scene-heading').attributes('inert')).toBeUndefined()
    await wrapper.get('[data-testid="scene-playback"]').trigger('click')
    expect(wrapper.getComponent(CollectionSceneViewport).props('paused')).toBe(true)
    await wrapper.get('button[aria-label="全屏观赏"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('button[aria-label="退出全屏"]').exists()).toBe(true)
    expect(wrapper.get('.scene-fullscreen-message').text()).toBe('')
  })

  it('announces unsupported fullscreen without an uncaught exception', async () => {
    const wrapper = mountPage()
    Object.defineProperty(wrapper.get('.scene-stage').element, 'requestFullscreen', {
      value: undefined,
    })
    await wrapper.get('button[aria-label="全屏观赏"]').trigger('click')
    expect(wrapper.get('.scene-fullscreen-message').text()).toContain('暂不支持')
    expect(wrapper.get('.scene-heading').attributes('inert')).toBeUndefined()
  })

  it('retains an exit route if the browser rejects an explicit fullscreen exit', async () => {
    const wrapper = mountPage()
    await wrapper.get('button[aria-label="全屏观赏"]').trigger('click')
    await flushPromises()
    exitFullscreen.mockRejectedValueOnce(new Error('exit failed'))
    await wrapper.get('button[aria-label="退出全屏"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('.scene-fullscreen-message').text()).toContain('Esc')
    expect(wrapper.get('button[aria-label="退出全屏"]').attributes('aria-disabled')).toBe('false')
    changeFullscreen(null)
    await wrapper.vm.$nextTick()
    expect(wrapper.get('.scene-heading').attributes('inert')).toBeUndefined()
  })

  it('exits its fullscreen and releases background and document listeners on unmount', async () => {
    const removeEventListener = vi.spyOn(document, 'removeEventListener')
    const wrapper = mountPage()
    await wrapper.get('button[aria-label="全屏观赏"]').trigger('click')
    await flushPromises()
    const heading = wrapper.get('.scene-heading').element
    wrapper.unmount()
    wrappers.splice(wrappers.indexOf(wrapper), 1)
    await flushPromises()
    expect(exitFullscreen).toHaveBeenCalledOnce()
    expect(heading.hasAttribute('inert')).toBe(false)
    expect(removeEventListener).toHaveBeenCalledWith('fullscreenchange', expect.any(Function))
  })

  it('closes a fullscreen request that finishes after the page has unmounted', async () => {
    let completeRequest!: () => void
    requestFullscreen.mockImplementationOnce(function (this: HTMLElement) {
      return new Promise<void>((resolve) => {
        completeRequest = () => {
          changeFullscreen(this)
          resolve()
        }
      })
    })
    const wrapper = mountPage()
    await wrapper.get('button[aria-label="全屏观赏"]').trigger('click')
    wrapper.unmount()
    wrappers.splice(wrappers.indexOf(wrapper), 1)
    completeRequest()
    await flushPromises()
    expect(fullscreenElement).toBeNull()
    expect(exitFullscreen).toHaveBeenCalledOnce()
  })

  it('does not exit another element’s fullscreen when unmounted', async () => {
    const wrapper = mountPage()
    const otherStage = document.createElement('div')
    changeFullscreen(otherStage)
    wrapper.unmount()
    wrappers.splice(wrappers.indexOf(wrapper), 1)
    await flushPromises()
    expect(exitFullscreen).not.toHaveBeenCalled()
  })

  // User explicitly removed the lower-left legend for an unobstructed wallpaper (2026-11-21).
  it('omits the legend in ordinary viewing as well as fullscreen', () => {
    const wrapper = mountPage()
    expect(wrapper.find('[aria-label="场景图例"]').exists()).toBe(false)
    expect(wrapper.find('.scene-legend').exists()).toBe(false)
  })

  it('hides every overlay after 2600ms only in fullscreen and keeps playback unchanged', async () => {
    const wrapper = mountPage()
    const viewport = wrapper.getComponent(CollectionSceneViewport)
    await vi.advanceTimersByTimeAsync(3000)
    expect(viewport.props('controlsVisible')).toBe(true)
    const button = wrapper.get<HTMLButtonElement>('.scene-fullscreen')
    button.element.focus()
    await button.trigger('click')
    await flushPromises()
    expect(viewport.props('immersive')).toBe(true)
    await vi.advanceTimersByTimeAsync(2599)
    expect(viewport.props('controlsVisible')).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(viewport.props('controlsVisible')).toBe(false)
    expect(wrapper.get('.scene-stage').classes()).toContain('scene-idle')
    expect(wrapper.get('.scene-footer').attributes('inert')).toBeDefined()
    expect(wrapper.get('.scene-footer').attributes('aria-hidden')).toBe('true')
    expect(viewport.props()).toMatchObject({ paused: false, speed: 1 })
    changeFullscreen(null)
    await wrapper.vm.$nextTick()
    expect(viewport.props()).toMatchObject({ immersive: false, controlsVisible: true })
    expect(document.activeElement).toBe(button.element)
    // jsdom schedules a zero-delay selectionchange when focus moves.
    await vi.advanceTimersByTimeAsync(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['pointermove', 'pointerdown', 'keydown'])(
    'reveals idle controls on %s and rearms inactivity',
    async (event) => {
      const wrapper = mountPage()
      await wrapper.get('.scene-fullscreen').trigger('click')
      await flushPromises()
      await vi.advanceTimersByTimeAsync(2600)
      const stage = wrapper.get('.scene-stage')
      await stage.trigger(event, { key: 'ArrowLeft', pointerType: 'mouse' })
      expect(wrapper.getComponent(CollectionSceneViewport).props('controlsVisible')).toBe(true)
      await vi.advanceTimersByTimeAsync(2600)
      expect(wrapper.getComponent(CollectionSceneViewport).props('controlsVisible')).toBe(false)
    },
  )

  it('consumes the touch that wakes a hidden toolbar without activating playback or fullscreen', async () => {
    const wrapper = mountPage()
    await wrapper.get('.scene-fullscreen').trigger('click')
    await flushPromises()
    await vi.advanceTimersByTimeAsync(2600)
    const playback = wrapper.get('[data-testid="scene-playback"]')
    const wake = new Event('pointerdown', { bubbles: true, cancelable: true })
    Object.defineProperty(wake, 'pointerType', { value: 'touch' })
    playback.element.dispatchEvent(wake)
    await wrapper.vm.$nextTick()
    await playback.trigger('click')
    expect(wake.defaultPrevented).toBe(true)
    expect(wrapper.getComponent(CollectionSceneViewport).props('paused')).toBe(false)
    expect(exitFullscreen).not.toHaveBeenCalled()
    await playback.trigger('pointerdown', { pointerType: 'touch' })
    await playback.trigger('click')
    expect(wrapper.getComponent(CollectionSceneViewport).props('paused')).toBe(true)
  })

  it('pins visible controls while hovered and resumes inactivity after leaving them', async () => {
    const wrapper = mountPage()
    await wrapper.get('.scene-fullscreen').trigger('click')
    await flushPromises()
    const toolbar = wrapper.get('.scene-controls')
    await toolbar.trigger('pointerover', { pointerType: 'mouse' })
    await vi.advanceTimersByTimeAsync(5000)
    expect(wrapper.getComponent(CollectionSceneViewport).props('controlsVisible')).toBe(true)
    await toolbar.trigger('pointerout', { relatedTarget: wrapper.get('canvas').element })
    await vi.advanceTimersByTimeAsync(2600)
    expect(wrapper.getComponent(CollectionSceneViewport).props('controlsVisible')).toBe(false)
  })

  it('recognizes keyboard entry from outside the stage and removes the document keyboard listener', async () => {
    const remove = vi.spyOn(document, 'removeEventListener')
    const wrapper = mountPage()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    wrapper.get<HTMLCanvasElement>('canvas').element.focus()
    await wrapper.vm.$nextTick()
    expect(wrapper.get('.scene-stage').classes()).toContain('scene-keyboard')
    wrapper.unmount()
    wrappers.splice(wrappers.indexOf(wrapper), 1)
    expect(remove).toHaveBeenCalledWith('keydown', expect.any(Function), true)
  })

  it('handles Escape even if fullscreen focus was lost to the document', async () => {
    const wrapper = mountPage()
    await wrapper.get('.scene-fullscreen').trigger('click')
    await flushPromises()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(fullscreenElement).toBeNull()
    expect(exitFullscreen).toHaveBeenCalledOnce()
  })

  it('parks pointer focus before making controls inert without leaving a second idle timer', async () => {
    const wrapper = mountPage()
    await wrapper.get('.scene-fullscreen').trigger('click')
    await flushPromises()
    const playback = wrapper.get<HTMLButtonElement>('[data-testid="scene-playback"]')
    await playback.trigger('pointerdown', { pointerType: 'mouse' })
    playback.element.focus()
    await playback.trigger('pointerout', { relatedTarget: wrapper.get('canvas').element })
    await vi.advanceTimersByTimeAsync(2600)
    await vi.advanceTimersByTimeAsync(1)
    expect(wrapper.getComponent(CollectionSceneViewport).props('controlsVisible')).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('.scene-stage').element)
    expect(wrapper.get('.scene-stage').classes()).not.toContain('scene-keyboard')
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([false, true])(
    'reveals on Tab into canvas or Exit and keeps subsequent keyboard toolbar focus visible (shift=%s)',
    async (shiftKey) => {
      const wrapper = mountPage()
      await wrapper.get('.scene-fullscreen').trigger('click')
      await flushPromises()
      await vi.advanceTimersByTimeAsync(2600)
      await wrapper.get('.scene-stage').trigger('keydown', { key: 'Tab', shiftKey })
      // Wait for the Vue reveal and focus handoff rather than inspecting synchronously.
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(
          wrapper.get(shiftKey ? '.scene-fullscreen' : 'canvas').element,
        )
        expect(wrapper.get('.scene-footer').attributes('inert')).toBeUndefined()
        expect(wrapper.getComponent(CollectionSceneViewport).props('controlsVisible')).toBe(true)
      })
      if (!shiftKey) {
        // Canvas is the first focus stop; entering the toolbar later keeps it visible.
        wrapper.get<HTMLButtonElement>('.reset-stub').element.focus()
        await wrapper.vm.$nextTick()
      }
      await vi.advanceTimersByTimeAsync(5000)
      expect(wrapper.getComponent(CollectionSceneViewport).props('controlsVisible')).toBe(true)
      wrapper.get<HTMLCanvasElement>('canvas').element.focus()
      await flushPromises()
      await vi.advanceTimersByTimeAsync(2600)
      expect(wrapper.getComponent(CollectionSceneViewport).props('controlsVisible')).toBe(false)
    },
  )

  it('tabs from Exit to the canvas without activating Reset or changing playback', async () => {
    const wrapper = mountPage()
    await wrapper.get('.scene-fullscreen').trigger('click')
    await flushPromises()
    await vi.advanceTimersByTimeAsync(2600)
    await wrapper.get('.scene-stage').trigger('keydown', { key: 'Tab' })
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(wrapper.get('canvas').element)
    })
    const reset = vi.fn()
    wrapper.get('.reset-stub').element.addEventListener('click', reset)
    const exit = wrapper.get<HTMLButtonElement>('.scene-fullscreen')
    exit.element.focus()
    await exit.trigger('keydown', { key: 'Tab' })
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(wrapper.get('canvas').element)
    })
    expect(reset).not.toHaveBeenCalled()
    expect(wrapper.getComponent(CollectionSceneViewport).props()).toMatchObject({
      paused: false,
      speed: 1,
      immersive: true,
      controlsVisible: true,
    })
    expect(exitFullscreen).not.toHaveBeenCalled()
  })

  it('leaves reverse Tab from Reset to the native preceding canvas and wraps reverse Tab from canvas to Exit', async () => {
    const wrapper = mountPage()
    await wrapper.get('.scene-fullscreen').trigger('click')
    await flushPromises()
    const reset = wrapper.get<HTMLButtonElement>('.reset-stub')
    reset.element.focus()
    const reverseTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    })
    reset.element.dispatchEvent(reverseTab)
    await flushPromises()
    // jsdom does not perform native Tab navigation; it must remain uncancelled here.
    expect(reverseTab.defaultPrevented).toBe(false)
    const canvas = wrapper.get<HTMLCanvasElement>('canvas')
    canvas.element.focus()
    await canvas.trigger('keydown', { key: 'Tab', shiftKey: true })
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(wrapper.get('.scene-fullscreen').element)
    })
  })

  it('keeps loading, failure and fullscreen errors out of idle mode and resumes after recovery', async () => {
    const wrapper = mountPage()
    const viewport = wrapper.getComponent(CollectionSceneViewport)
    await wrapper.get('.scene-fullscreen').trigger('click')
    await flushPromises()
    for (const state of ['loading', 'failed']) {
      viewport.vm.$emit('state-change', state)
      await wrapper.vm.$nextTick()
      await vi.advanceTimersByTimeAsync(5000)
      expect(viewport.props('controlsVisible')).toBe(true)
      expect(wrapper.get('.scene-stage').classes()).not.toContain('scene-idle')
    }
    viewport.vm.$emit('state-change', 'ready')
    await wrapper.vm.$nextTick()
    await vi.advanceTimersByTimeAsync(2600)
    expect(viewport.props('controlsVisible')).toBe(false)
    await wrapper.get('.scene-stage').trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(fullscreenElement).toBeNull()
    await wrapper.get('.scene-fullscreen').trigger('click')
    await flushPromises()
    exitFullscreen.mockRejectedValueOnce(new Error('denied'))
    await wrapper.get('.scene-fullscreen').trigger('click')
    await flushPromises()
    await vi.advanceTimersByTimeAsync(5000)
    expect(wrapper.get('.scene-fullscreen-message').text()).toContain('Esc')
    expect(viewport.props('controlsVisible')).toBe(true)
  })

  it('clears the inactivity timer on unmount', async () => {
    const wrapper = mountPage()
    await wrapper.get('.scene-fullscreen').trigger('click')
    await flushPromises()
    await vi.advanceTimersByTimeAsync(0)
    expect(vi.getTimerCount()).toBe(1)
    wrapper.unmount()
    wrappers.splice(wrappers.indexOf(wrapper), 1)
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(5000)
  })
})
