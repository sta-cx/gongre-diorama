import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

/** Track an accessibility preference and release its listener on unmount. */
export function useMediaQuery(query: string): Ref<boolean> {
  const matches = ref(false)
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return matches
  const media = window.matchMedia(query)
  matches.value = media.matches
  const sync = (event: MediaQueryListEvent) => { matches.value = event.matches }
  onMounted(() => {
    matches.value = media.matches
    media.addEventListener('change', sync)
  })
  onBeforeUnmount(() => media.removeEventListener('change', sync))
  return matches
}
