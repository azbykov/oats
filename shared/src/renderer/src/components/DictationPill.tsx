import { useEffect, useState } from 'react'
import type { DictationPillView, Theme } from '../../../common/types'
import { useFloatingTheme } from './floating'
import { GrainSpinner } from './Logo'
import { DancingBars } from './ui'

// The dictation pill (main/dictation.ts): a capsule at the bottom of the screen while the
// user dictates. It never takes clicks; the sidecar decides what it shows.

type View = DictationPillView & { theme: Theme }

export function DictationPill() {
  const [view, setView] = useState<View | null>(null)
  const [level, setLevel] = useState(0)
  useEffect(() => {
    window.oats.getDictationPill().then((v) => v && setView(v))
    const offView = window.oats.onDictationPill(setView)
    const offLevel = window.oats.onDictationLevel(setLevel)
    return () => {
      offView()
      offLevel()
    }
  }, [])
  useFloatingTheme(view?.theme)
  if (!view) return null

  return (
    <div className="flex h-full w-full items-center justify-center select-none">
      <PillBody view={view} level={level} />
    </div>
  )
}

/** The capsule itself, also played by the demo on the Dictation settings page. */
export function PillBody({ view, level }: { view: DictationPillView; level: number }) {
  return (
    <div className="dictation-pill flex h-10 animate-[dictation-pill-in_180ms_ease-out] items-center gap-2.5 rounded-full border border-hairline bg-surface-elevated px-4 text-[13px] text-ink-primary shadow-[0_4px_20px_rgba(0,0,0,0.16)]">
      {view.mode === 'recording' && (
        <>
          <DancingBars active level={level} />
          <span className="text-ink-secondary">{view.locked ? 'Listening · tap to stop' : 'Listening'}</span>
        </>
      )}
      {view.mode === 'transcribing' && (
        <>
          <GrainSpinner className="size-4 text-ink-tertiary" />
          <span className="text-ink-secondary">Transcribing…</span>
        </>
      )}
      {view.mode === 'message' && <span className="text-ink-secondary">{view.text}</span>}
    </div>
  )
}
