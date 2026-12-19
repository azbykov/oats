// How often `listen` re-transcribes the open utterance to show partial text, on this computer.
//
// A partial decodes everything said since the last pause, up to 20 s, again and again, so on a slow
// processor partials alone can keep it busy (an old laptop: half the CPU with GigaAM). `listen`
// measures how many seconds of work each second of audio takes for each engine (`EngineSpeed`) and
// spaces partials so they use at most a quarter of the time; when even the finals need half of real
// time, partials stop and only finished lines are shown. Finals are never held back.
//
// Used by the Node sidecar (sidecar/listen.ts); the Swift sidecar has the same rule
// (native/audio/Sources/OatsAudio/Listen.swift, `partialInterval`): keep them in step.

/** Share of the time partials may take. */
export const PARTIAL_BUDGET = 0.25
/** Past this many seconds of work per second of audio, no partials. */
export const NO_PARTIALS_ABOVE = 0.5

/**
 * Seconds between partials, or null for none. `open`: seconds of speech in the open utterance;
 * `rtf`: measured seconds of work per second of audio (undefined until measured); `growing`: the
 * engine decodes the whole utterance each time and gets slower as it grows (GigaAM).
 */
export function partialInterval(open: number, rtf: number | undefined, growing: boolean): number | null {
  const base = growing ? Math.max(1, open / 4) : 1
  if (rtf === undefined) return base
  if (rtf > NO_PARTIALS_ABOVE) return null
  return Math.max(base, (rtf * open) / PARTIAL_BUDGET)
}

/** Seconds of work per second of audio, per engine, smoothed over the last decodes. */
export class EngineSpeed {
  private rtf = new Map<string, number>()

  record(engine: string, seconds: number, audioSeconds: number) {
    // Very short clips are mostly fixed overhead and would overstate it.
    if (audioSeconds < 1) return
    const r = seconds / audioSeconds
    const old = this.rtf.get(engine)
    this.rtf.set(engine, old === undefined ? r : old * 0.8 + r * 0.2)
  }

  get(engine: string): number | undefined {
    return this.rtf.get(engine)
  }
}
