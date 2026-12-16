import { useEffect } from 'react'
import type { IndicatorState } from '../../../common/types'
import { mergeTranscript } from './format'
import { useStore } from './store'
import { elapsedMs } from './transcription'

// The main window's side of the live indicator (main/indicator.ts): it records, so it tells
// the indicator what to show, and opens the note when the indicator is clicked.

/** How many lines of the transcript the indicator shows on hover. */
const LINES = 20

/** What the indicator shows now: only while recording (main also hides it while this window is in front). */
function indicatorState(): IndicatorState | null {
  const { recording, data, partials } = useStore.getState()
  const { noteId, status } = recording
  if (status !== 'starting' && status !== 'recording') return null
  const note = noteId ? data?.notes.find((n) => n.id === noteId) : undefined
  if (!noteId || !note) return null
  // Only the end is merged: this runs on every partial of a long call.
  const lines = mergeTranscript(note.transcript.slice(-LINES * 3))
    .slice(-LINES)
    .map((s) => ({ id: s.id, speaker: s.speaker, text: s.text }))
  const base = { noteId, at: Date.now(), lines, partials }
  // Capture is starting: the clock stands where the note's recording left off.
  if (status === 'starting') {
    const recorded = Math.max(note.recordedMs ?? 0, note.transcript.at(-1)?.end ?? 0)
    return { ...base, status: 'starting', running: false, elapsedMs: recorded }
  }
  return { ...base, status: recording.loadingModel ? 'starting' : 'recording', running: true, elapsedMs: elapsedMs() }
}

/** Same thing shown: a running clock carries on by itself, so its time doesn't count. */
const sameAs = (a: IndicatorState | null, b: IndicatorState | null) =>
  JSON.stringify(a && { ...a, at: 0, elapsedMs: a.running ? 0 : a.elapsedMs }) ===
  JSON.stringify(b && { ...b, at: 0, elapsedMs: b.running ? 0 : b.elapsedMs })

export function useLiveIndicator() {
  useEffect(() => {
    let sent: IndicatorState | null = null
    const sync = () => {
      const next = indicatorState()
      if (sameAs(next, sent)) return
      sent = next
      window.oats.setIndicatorState(next)
    }
    sync()
    const unsubscribe = useStore.subscribe((s, prev) => {
      if (s.recording !== prev.recording || s.data !== prev.data || s.partials !== prev.partials) sync()
      // While this window is in front the indicator is hidden: no level to send.
      if (s.level !== prev.level && sent?.running && !document.hasFocus()) window.oats.sendIndicatorLevel(s.level)
    })
    const offOpen = window.oats.onIndicatorOpenNote((id) => useStore.getState().navigate({ view: 'note', id }))
    return () => {
      unsubscribe()
      offOpen()
      window.oats.setIndicatorState(null)
    }
  }, [])
}
