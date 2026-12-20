import { peakWindowRMS, SAMPLE_RATE } from '../common/spelt'

// The dictation state machine of SpeltCore's DictationController.swift, in TypeScript for
// Windows (main/dictation-win.ts). The rules are the same:
// - hold the key, speak, release: the text is typed;
// - tap the key twice quickly: hands-free; the next press stops it;
// - Esc cancels; another key while holding cancels too (it was a shortcut).
// Key times come from the keyboard hook, so a busy main thread can't stretch a tap.

export interface Recognised {
  text: string
  language: string
  engine: string
  ms: number
}

export interface ControllerDeps {
  ui: {
    showRecording(locked: boolean): void
    showTranscribing(): void
    hide(): void
    /** A short message that disappears by itself. */
    flash(text: string, seconds?: number): void
  }
  isEngineReady(): boolean
  /** Rejects with what to show when the microphone can't start. */
  startRecording(): Promise<void>
  /** 16 kHz mono; waits for a start still in progress. */
  stopRecording(): Promise<Float32Array>
  cancelRecording(): void
  recognise(samples: Float32Array): Promise<Recognised>
  /** Cleans up, applies the rules, types the text and reports it. */
  deliver(result: Recognised, audioSeconds: number): Promise<void>
  play(sound: 'start' | 'stop'): void
  /** While on, Esc belongs to dictation and doesn't reach the app. */
  captureEscape(on: boolean): void
}

export type ControllerState = { kind: 'idle' } | { kind: 'recording'; locked: boolean } | { kind: 'transcribing' }

/** Shorter presses count as taps, not as "hold to talk". */
export const TAP_MS = 300
/** How long to wait for the second tap of a double tap. */
export const DOUBLE_TAP_MS = 350
/** Below this level in every 100 ms window the clip is treated as silence. */
const SILENCE_RMS = 0.012

export class DictationController {
  state: ControllerState = { kind: 'idle' }
  private pressedAt = 0
  private tapTimer: ReturnType<typeof setTimeout> | null = null
  private ignoreNextRelease = false
  /** Bumped by every start and cancel, so late results of an old dictation are dropped. */
  private generation = 0

  constructor(private deps: ControllerDeps) {}

  private setState(next: ControllerState) {
    const wasIdle = this.state.kind === 'idle'
    this.state = next
    if (wasIdle !== (next.kind === 'idle')) this.deps.captureEscape(next.kind !== 'idle')
  }

  private clearTap() {
    if (this.tapTimer) clearTimeout(this.tapTimer)
    this.tapTimer = null
  }

  // ---- key events ----

  keyPressed(time: number) {
    const s = this.state
    if (s.kind === 'transcribing') return
    if (s.kind === 'recording') {
      if (s.locked) {
        this.ignoreNextRelease = true
        void this.finish()
        return
      }
      // Second tap of a double tap: keep recording hands-free.
      if (!this.tapTimer) return
      this.clearTap()
      this.ignoreNextRelease = true
      this.setState({ kind: 'recording', locked: true })
      this.deps.ui.showRecording(true)
      return
    }
    this.pressedAt = time
    void this.start()
  }

  keyReleased(time: number) {
    const held = time - this.pressedAt
    if (this.ignoreNextRelease) {
      this.ignoreNextRelease = false
      return
    }
    const s = this.state
    if (s.kind !== 'recording' || s.locked || this.tapTimer) return
    if (held >= TAP_MS) {
      void this.finish()
    } else {
      // A short tap: wait to see whether a second one follows.
      this.tapTimer = setTimeout(() => {
        this.tapTimer = null
        this.cancel(true)
      }, DOUBLE_TAP_MS)
    }
  }

  /** Another key while holding: the user meant a shortcut such as Alt+←. */
  otherKeyPressed() {
    if (this.state.kind === 'recording' && !this.state.locked) this.cancel(true)
  }

  /** True when Esc was used to cancel. */
  escapePressed(): boolean {
    if (this.state.kind === 'idle') return false
    this.cancel(false)
    return true
  }

  /** Dictation turned off or the engine went away mid-dictation. */
  reset() {
    if (this.state.kind !== 'idle') this.cancel(true)
  }

  // ---- flow ----

  private async start() {
    if (!this.deps.isEngineReady()) {
      this.deps.ui.flash('Модель ещё загружается…')
      return
    }
    const generation = ++this.generation
    this.setState({ kind: 'recording', locked: false })
    this.deps.ui.showRecording(false)
    try {
      await this.deps.startRecording()
    } catch (err) {
      if (generation !== this.generation) return
      this.clearTap()
      this.generation++
      this.setState({ kind: 'idle' })
      this.deps.ui.flash(err instanceof Error ? err.message : String(err))
      return
    }
    if (generation === this.generation && this.state.kind === 'recording') this.deps.play('start')
  }

  private async finish() {
    this.clearTap()
    const generation = this.generation
    this.setState({ kind: 'transcribing' })
    const samples = await this.deps.stopRecording().catch(() => new Float32Array(0))
    // Cancelled while the microphone was closing.
    if (generation !== this.generation) return

    const seconds = samples.length / SAMPLE_RATE
    if (seconds < 0.25) {
      this.setState({ kind: 'idle' })
      this.deps.ui.hide()
      return
    }
    if (peakWindowRMS(samples) < SILENCE_RMS) {
      this.setState({ kind: 'idle' })
      this.deps.ui.flash('Ничего не слышно')
      return
    }

    this.deps.play('stop')
    this.deps.ui.showTranscribing()
    let result: Recognised
    try {
      result = await this.deps.recognise(samples)
    } catch (err) {
      if (generation !== this.generation) return
      this.setState({ kind: 'idle' })
      this.deps.ui.flash(err instanceof Error ? err.message : String(err))
      return
    }
    if (generation !== this.generation || this.state.kind !== 'transcribing') return
    this.setState({ kind: 'idle' })
    await this.deps.deliver(result, seconds)
  }

  private cancel(silently: boolean) {
    this.clearTap()
    this.generation++
    this.deps.cancelRecording()
    this.setState({ kind: 'idle' })
    if (silently) this.deps.ui.hide()
    else this.deps.ui.flash('Отменено', 1)
  }
}
