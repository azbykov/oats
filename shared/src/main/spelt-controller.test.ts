import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DictationController, DOUBLE_TAP_MS, type ControllerDeps, type Recognised } from './spelt-controller'

// The Windows dictation state machine, held to SpeltCore's DictationController.swift.

const speech = (seconds: number) => Float32Array.from({ length: seconds * 16_000 }, (_, i) => 0.2 * Math.sin(i / 7))

function setup(clip = speech(1)) {
  const log: string[] = []
  const deps: ControllerDeps = {
    ui: {
      showRecording: (locked) => log.push(`recording${locked ? ' locked' : ''}`),
      showTranscribing: () => log.push('transcribing'),
      hide: () => log.push('hide'),
      flash: (text) => log.push(`flash ${text}`)
    },
    isEngineReady: () => true,
    startRecording: vi.fn(async () => {}),
    stopRecording: vi.fn(async () => clip),
    cancelRecording: vi.fn(),
    recognise: vi.fn(async () => ({ text: 'привет', language: 'ru', engine: 'gigaam', ms: 100 })),
    deliver: vi.fn(async (r) => void log.push(`deliver ${r.text}`)),
    play: (sound) => log.push(`play ${sound}`),
    captureEscape: (on) => log.push(`escape ${on ? 'on' : 'off'}`)
  }
  return { c: new DictationController(deps), deps, log }
}

const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('DictationController', () => {
  it('hold, speak, release: types the text', async () => {
    const { c, log } = setup()
    c.keyPressed(1000)
    await settle()
    c.keyReleased(2500)
    await settle()
    expect(log).toEqual([
      'escape on',
      'recording',
      'play start',
      'play stop',
      'transcribing',
      'escape off',
      'deliver привет'
    ])
    expect(c.state.kind).toBe('idle')
  })

  it('a single short tap is cancelled quietly after the double-tap window', async () => {
    const { c, deps, log } = setup()
    c.keyPressed(1000)
    await settle()
    c.keyReleased(1100)
    await vi.advanceTimersByTimeAsync(DOUBLE_TAP_MS + 10)
    expect(deps.cancelRecording).toHaveBeenCalled()
    expect(log.at(-1)).toBe('hide')
    expect(deps.recognise).not.toHaveBeenCalled()
  })

  it('a double tap records hands-free until the next press', async () => {
    const { c, deps, log } = setup()
    c.keyPressed(1000)
    await settle()
    c.keyReleased(1100)
    c.keyPressed(1200)
    c.keyReleased(1300)
    await vi.advanceTimersByTimeAsync(2000)
    expect(c.state).toEqual({ kind: 'recording', locked: true })
    expect(log).toContain('recording locked')
    c.keyPressed(5000)
    await settle()
    c.keyReleased(5100)
    await settle()
    expect(deps.recognise).toHaveBeenCalledOnce()
    expect(log.at(-1)).toBe('deliver привет')
  })

  it('another key while holding is a shortcut, not dictation', async () => {
    const { c, deps, log } = setup()
    c.keyPressed(1000)
    await settle()
    c.otherKeyPressed()
    c.keyReleased(2000)
    await settle()
    expect(deps.recognise).not.toHaveBeenCalled()
    expect(log.slice(-2)).toEqual(['escape off', 'hide'])
    expect(c.state.kind).toBe('idle')
  })

  it('Esc cancels while recognising and the late result is dropped', async () => {
    const { c, deps, log } = setup()
    let finish: (v: Recognised) => void = () => {}
    deps.recognise = vi.fn(() => new Promise<Recognised>((resolve) => (finish = resolve)))
    c.keyPressed(1000)
    await settle()
    c.keyReleased(2000)
    await settle()
    expect(c.escapePressed()).toBe(true)
    finish({ text: 'поздно', language: 'ru', engine: 'gigaam', ms: 1 })
    await settle()
    expect(deps.deliver).not.toHaveBeenCalled()
    expect(log).toContain('flash Отменено')
    expect(c.escapePressed()).toBe(false)
  })

  it('says so when nothing was heard', async () => {
    const { c, deps, log } = setup(new Float32Array(16_000))
    c.keyPressed(1000)
    await settle()
    c.keyReleased(2000)
    await settle()
    expect(log.at(-1)).toBe('flash Ничего не слышно')
    expect(deps.recognise).not.toHaveBeenCalled()
  })

  it('drops a clip too short to be speech', async () => {
    const { c, deps, log } = setup(speech(0.1))
    c.keyPressed(1000)
    await settle()
    c.keyReleased(1400)
    await settle()
    expect(log.at(-1)).toBe('hide')
    expect(deps.recognise).not.toHaveBeenCalled()
  })

  it('shows why the microphone did not start', async () => {
    const { c, deps, log } = setup()
    deps.startRecording = vi.fn(async () => {
      throw new Error('Нет доступа к микрофону')
    })
    c.keyPressed(1000)
    await settle()
    expect(log.at(-1)).toBe('flash Нет доступа к микрофону')
    expect(c.state.kind).toBe('idle')
  })

  it('waits for the model', async () => {
    const { c, deps, log } = setup()
    deps.isEngineReady = () => false
    c.keyPressed(1000)
    expect(log).toEqual(['flash Модель ещё загружается…'])
    expect(deps.startRecording).not.toHaveBeenCalled()
  })
})
