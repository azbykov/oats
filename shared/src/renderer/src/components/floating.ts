import { useEffect } from 'react'
import type { Theme } from '../../../common/types'

// Shared by the windows that float over other apps: the meeting card (main/pill.ts) and the
// live indicator (main/indicator.ts). Both are transparent and let clicks through, except
// over elements marked data-hit.

/** The app's theme; the window has no store of its own, so main sends it along. */
export function useFloatingTheme(theme: Theme | undefined) {
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () =>
      document.documentElement.classList.toggle('dark', theme === 'dark' || (theme !== 'light' && media.matches))
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])
}

/** Only elements marked data-hit catch the mouse; everything else passes through. */
export function useClickThrough() {
  useEffect(() => {
    let over = false
    const onMove = (e: MouseEvent) => {
      const hit = !!(e.target as Element | null)?.closest?.('[data-hit]')
      if (hit !== over) {
        over = hit
        window.oats.setIgnoreMouse(!hit)
      }
    }
    // A hidden window starts again letting clicks through (main resets it when showing).
    const onVisibility = () => {
      if (document.hidden) over = false
    }
    window.addEventListener('mousemove', onMove)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('mousemove', onMove)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
}
