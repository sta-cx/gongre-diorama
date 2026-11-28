import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'

const renderer = vi.hoisted(() => ({
  setImmersive: vi.fn(),
  setPlayback: vi.fn(),
  reset: vi.fn(),
  dispose: vi.fn(),
  create: vi.fn(),
}))
let resolveImport: () => void
let importGate: Promise<void>
const wrappers: VueWrapper[] = []
async function render(paused = false) {
  const { default: Viewport } = await import('./CollectionSceneViewport.vue')
  const wrapper = mount(Viewport, { props: { paused, speed: 1 } })
  wrappers.push(wrapper)
  return wrapper
}
beforeEach(() => {
  vi.resetModules()
  vi.resetAllMocks()
  importGate = new Promise((resolve) => {
    resolveImport = resolve
  })
  renderer.create.mockImplementation(() => renderer)
  vi.doMock('./scene-world', async () => {
    await importGate
    return { createSceneWorld: renderer.create }
  })
})
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  resolveImport()
  vi.doUnmock('./scene-world')
})
describe('ambient viewport lifecycle', () => {
  it('keeps loading readable and never constructs a world after unmount', async () => {
    const wrapper = await render()
    expect(wrapper.attributes('aria-busy')).toBe('true')
    expect(wrapper.text()).toContain('正在加载')
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    wrapper.unmount()
    resolveImport()
    await flushPromises()
    expect(renderer.create).not.toHaveBeenCalled()
  })
  it('applies latest playback props after loading, updates and releases the same world', async () => {
    const wrapper = await render()
    await wrapper.setProps({ paused: true, speed: 0.5 })
    resolveImport()
    await flushPromises()
    expect(renderer.create).toHaveBeenCalledWith(wrapper.get('.scene-host').element)
    expect(renderer.setPlayback).toHaveBeenLastCalledWith(true, 0.5)
    expect(wrapper.attributes('aria-busy')).toBe('false')
    await wrapper.setProps({ paused: false, speed: 2 })
    expect(renderer.setPlayback).toHaveBeenLastCalledWith(false, 2)
    expect(renderer.create).toHaveBeenCalledOnce()
    expect(wrapper.text()).toContain('方向键旋转')
    expect(wrapper.text()).toContain('+/− 缩放')
    await wrapper.get('button').trigger('click')
    expect(renderer.reset).toHaveBeenCalledOnce()
    wrapper.unmount()
    expect(renderer.dispose).toHaveBeenCalledOnce()
  })
  it('honors a parent-provided initial pause and manual resume', async () => {
    const wrapper = await render(true)
    resolveImport()
    await flushPromises()
    expect(renderer.setPlayback).toHaveBeenCalledWith(true, 1)
    await wrapper.setProps({ paused: false })
    expect(renderer.setPlayback).toHaveBeenLastCalledWith(false, 1)
  })
  it('returns focus to the canvas after resetting so keyboard camera controls remain available', async () => {
    const canvas = document.createElement('canvas')
    canvas.tabIndex = 0
    renderer.create.mockImplementationOnce((host: HTMLElement) => {
      host.append(canvas)
      return renderer
    })
    const wrapper = await render()
    document.body.append(wrapper.element)
    resolveImport()
    await flushPromises()
    const button = wrapper.get<HTMLButtonElement>('button')
    button.element.focus()
    await button.trigger('click')
    expect(document.activeElement).toBe(canvas)
    wrapper.element.remove()
  })
  it('moves focus from a successful retry into the replacement canvas', async () => {
    const canvas = document.createElement('canvas')
    canvas.tabIndex = 0
    renderer.create
      .mockImplementationOnce(() => {
        throw new Error('context unavailable')
      })
      .mockImplementationOnce((host: HTMLElement) => {
        host.append(canvas)
        return renderer
      })
    const wrapper = await render()
    document.body.append(wrapper.element)
    resolveImport()
    await flushPromises()
    const retry = wrapper.get<HTMLButtonElement>('.scene-message button')
    retry.element.focus()
    await retry.trigger('click')
    await flushPromises()
    expect(document.activeElement).toBe(canvas)
    wrapper.element.remove()
  })
  it('shows a safe fallback and retries with current playback settings', async () => {
    renderer.create.mockImplementationOnce(() => {
      throw new Error('internal GPU message')
    })
    const wrapper = await render()
    resolveImport()
    await flushPromises()
    expect(wrapper.text()).toContain('小世界暂时无法展开')
    expect(wrapper.text()).not.toContain('internal GPU message')
    await wrapper.setProps({ paused: true, speed: 2 })
    await wrapper.get('.scene-message button').trigger('click')
    await flushPromises()
    expect(renderer.create).toHaveBeenCalledTimes(2)
    expect(renderer.setPlayback).toHaveBeenLastCalledWith(true, 2)
    expect(wrapper.find('.scene-message').exists()).toBe(false)
  })
  it('ignores stale imports when an error and retry happen before loading finishes', async () => {
    const wrapper = await render()
    wrapper.get('.scene-host').element.dispatchEvent(new Event('collection-scene-error'))
    await flushPromises()
    await wrapper.get('.scene-message button').trigger('click')
    resolveImport()
    await flushPromises()
    expect(renderer.create).toHaveBeenCalledOnce()
    expect(wrapper.find('.scene-message').exists()).toBe(false)
  })
  it('disposes on runtime failure and removes its host listener on unmount', async () => {
    const wrapper = await render()
    resolveImport()
    await flushPromises()
    const host = wrapper.get('.scene-host').element
    host.dispatchEvent(new Event('collection-scene-error'))
    await flushPromises()
    expect(wrapper.text()).toContain('小世界暂时无法展开')
    expect(renderer.dispose).toHaveBeenCalledOnce()
    wrapper.unmount()
    host.dispatchEvent(new Event('collection-scene-error'))
    expect(renderer.dispose).toHaveBeenCalledOnce()
  })
  it('disposes a world that fails synchronously during creation instead of showing ready', async () => {
    renderer.create.mockImplementationOnce((host: HTMLElement) => {
      host.dispatchEvent(new Event('collection-scene-error'))
      return renderer
    })
    const wrapper = await render()
    resolveImport()
    await flushPromises()
    expect(renderer.dispose).toHaveBeenCalledOnce()
    expect(wrapper.text()).toContain('小世界暂时无法展开')
  })
  it('releases a world whose playback setup fails and allows retry', async () => {
    renderer.setPlayback.mockImplementationOnce(() => {
      throw new Error('failed setup')
    })
    const wrapper = await render()
    resolveImport()
    await flushPromises()
    expect(renderer.dispose).toHaveBeenCalledOnce()
    expect(wrapper.text()).toContain('小世界暂时无法展开')
    await wrapper.get('.scene-message button').trigger('click')
    await flushPromises()
    expect(wrapper.find('.scene-message').exists()).toBe(false)
  })

  it('sets the latest immersive mode before playback and updates the existing world', async () => {
    const wrapper = await render()
    await wrapper.setProps({ immersive: true })
    resolveImport()
    await flushPromises()
    expect(renderer.setImmersive).toHaveBeenLastCalledWith(true)
    expect(renderer.setImmersive.mock.invocationCallOrder[0]).toBeLessThan(
      renderer.setPlayback.mock.invocationCallOrder[0]!,
    )
    await wrapper.setProps({ immersive: false })
    expect(renderer.setImmersive).toHaveBeenLastCalledWith(false)
    expect(renderer.create).toHaveBeenCalledOnce()
  })

  it('defaults immersive off and tools visible, then makes idle tools inert independently of the world', async () => {
    const wrapper = await render()
    resolveImport()
    await flushPromises()
    expect(renderer.setImmersive).toHaveBeenCalledWith(false)
    const tools = wrapper.get('.scene-tools')
    expect(tools.attributes('inert')).toBeUndefined()
    await wrapper.setProps({ controlsVisible: false, immersive: true })
    expect(tools.attributes('inert')).toBeDefined()
    expect(tools.attributes('aria-hidden')).toBe('true')
    expect(tools.classes()).toContain('scene-tools-hidden')
    await wrapper.setProps({ controlsVisible: true })
    expect(tools.attributes('inert')).toBeUndefined()
    expect(renderer.setPlayback).toHaveBeenCalledTimes(1)
  })

  it('reports loading, ready and runtime failure while preserving loading and retry when controls are hidden', async () => {
    const wrapper = await render()
    await wrapper.setProps({ controlsVisible: false, immersive: true })
    expect(wrapper.emitted('state-change')).toEqual([['loading']])
    expect(wrapper.get('.scene-message').text()).toContain('正在加载')
    expect(wrapper.get('.scene-message').attributes('inert')).toBeUndefined()
    resolveImport()
    await flushPromises()
    expect(wrapper.emitted('state-change')?.at(-1)).toEqual(['ready'])
    wrapper.get('.scene-host').element.dispatchEvent(new Event('collection-scene-error'))
    await flushPromises()
    expect(wrapper.emitted('state-change')?.at(-1)).toEqual(['failed'])
    const retry = wrapper.get('.scene-message button')
    expect(retry.attributes('disabled')).toBeUndefined()
    expect(retry.element.closest('[inert]')).toBeNull()
    await retry.trigger('click')
    await flushPromises()
    expect(wrapper.emitted('state-change')?.at(-1)).toEqual(['ready'])
    expect(renderer.setImmersive).toHaveBeenLastCalledWith(true)
  })

  it('recovers safely when immersive setup or updates fail', async () => {
    renderer.setImmersive.mockImplementationOnce(() => {
      throw new Error('camera failed')
    })
    const wrapper = await render()
    resolveImport()
    await flushPromises()
    expect(wrapper.find('.scene-message button').exists()).toBe(true)
    expect(renderer.dispose).toHaveBeenCalledOnce()
    await wrapper.get('.scene-message button').trigger('click')
    await flushPromises()
    renderer.setImmersive.mockImplementationOnce(() => {
      throw new Error('camera failed')
    })
    await wrapper.setProps({ immersive: true })
    expect(wrapper.find('.scene-message button').exists()).toBe(true)
    expect(renderer.dispose).toHaveBeenCalledTimes(2)
  })
})
