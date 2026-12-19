import { useEffect } from 'react'

// The hidden window that records dictations on Windows (main/dictation-win.ts): on "start"
// it opens the microphone at 16 kHz mono and streams it to main until "stop"; it also
// plays the start and stop sounds. On the Mac SpeltCore records in the sidecar instead.

const RATE = 16_000
/** Samples per message to main: 50 ms, so the pill's bars move smoothly. */
const BATCH = RATE / 20

let ctx: AudioContext | null = null
let stream: MediaStream | null = null
let node: AudioWorkletNode | null = null
let pending: Float32Array[] = []
let pendingLength = 0
/** Bumped by every start and stop: a start that finishes after a stop closes what it opened. */
let generation = 0

function flush() {
  if (!pendingLength) return
  const out = new Float32Array(pendingLength)
  let offset = 0
  for (const p of pending) {
    out.set(p, offset)
    offset += p.length
  }
  pending = []
  pendingLength = 0
  window.oats.dictationMicChunk(out)
}

async function context() {
  if (!ctx || ctx.state === 'closed') {
    ctx = new AudioContext({ sampleRate: RATE })
    await ctx.audioWorklet.addModule('./pcm-recorder.js')
  }
  if (ctx.state === 'suspended') await ctx.resume()
  return ctx
}

async function start() {
  stop(false)
  const current = generation
  try {
    const ac = await context()
    const opened = await navigator.mediaDevices.getUserMedia({
      // The voice as it is: Windows's own processing can clip the first syllable.
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true }
    })
    if (current !== generation) {
      for (const t of opened.getTracks()) t.stop()
      return
    }
    stream = opened
    node = new AudioWorkletNode(ac, 'pcm-recorder')
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      pending.push(e.data)
      pendingLength += e.data.length
      if (pendingLength >= BATCH) flush()
    }
    const mute = ac.createGain()
    mute.gain.value = 0
    ac.createMediaStreamSource(stream).connect(node)
    node.connect(mute).connect(ac.destination)
    window.oats.dictationMicEvent({ type: 'started' })
  } catch (err) {
    if (current !== generation) return
    stop(false)
    const denied = err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError')
    window.oats.dictationMicEvent({
      type: 'error',
      message: denied ? 'Нет доступа к микрофону' : err instanceof Error ? err.message : String(err)
    })
  }
}

function stop(report = true) {
  generation++
  node?.port.close()
  node?.disconnect()
  node = null
  for (const t of stream?.getTracks() ?? []) t.stop()
  stream = null
  if (report) {
    flush()
    window.oats.dictationMicEvent({ type: 'stopped' })
  }
  pending = []
  pendingLength = 0
}

/** Two short notes, up for "listening", down for "got it". */
async function play(sound: 'start' | 'stop') {
  const ac = await context()
  const [from, to] = sound === 'start' ? [880, 1320] : [990, 660]
  const t = ac.currentTime
  const osc = ac.createOscillator()
  const gain = ac.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(from, t)
  osc.frequency.exponentialRampToValueAtTime(to, t + 0.07)
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.exponentialRampToValueAtTime(0.12, t + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12)
  osc.connect(gain).connect(ac.destination)
  osc.start(t)
  osc.stop(t + 0.13)
}

export function DictationMic() {
  useEffect(() => {
    const off = window.oats.onDictationMicCommand((command) => {
      if (command.type === 'start') void start()
      else if (command.type === 'stop') stop()
      else if (command.type === 'play' && command.sound) play(command.sound).catch(() => {})
    })
    window.oats.dictationMicEvent({ type: 'ready' })
    return () => {
      off()
      stop(false)
    }
  }, [])
  return null
}
