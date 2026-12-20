import { app, BrowserWindow } from 'electron'
import { execFileSync, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ASR_MODELS, DEFAULT_MODEL, GGML_DIR, GIGAAM_DIR, GIGAAM_FILES } from '../common/asr-models'
import type { AsrEvent, GigaAMStatus, RussianEngine, WhisperModel } from '../common/types'
import { audioEngine, audioHelper, NOT_INSTALLED, spawnAudio } from './sidecar'
import { product } from './product'

// Local Whisper transcription through `oats-audio listen` (WhisperKit on Apple
// Silicon, whisper.cpp elsewhere). One long-lived process serves both channels
// so the model is loaded once.

const whisperModels = () => ASR_MODELS[audioEngine()]

// Independent of userData so test profiles (OATS_USER_DATA) share downloads.
const modelsDir = () => join(app.getPath('appData'), product.modelsFolder, 'models')
export const whisperModelsDir = modelsDir
const modelFolder = (id: string) =>
  audioEngine() === 'whisperkit'
    ? join(modelsDir(), 'models', 'argmaxinc', 'whisperkit-coreml', id)
    : join(modelsDir(), GGML_DIR, `${id}.bin`)

/** The preferred model if downloaded, else any downloaded one. */
export function readyModel(preferred: string): string | null {
  if (existsSync(modelFolder(preferred))) return preferred
  return whisperModels().find((m) => existsSync(modelFolder(m.id)))?.id ?? null
}

/** A model id from settings that this engine knows, e.g. after moving data between a Mac and a PC. */
export function knownModel(id: string) {
  return whisperModels().some((m) => m.id === id) ? id : DEFAULT_MODEL[audioEngine()]
}

const downloads = new Map<string, Pick<WhisperModel, 'stage' | 'progress' | 'error'>>()

export function listModels(): WhisperModel[] {
  return whisperModels().map(({ id, label, size }) => {
    const d = downloads.get(id)
    if (d && !d.error) return { id, label, size, status: 'downloading', ...d }
    return { id, label, size, status: existsSync(modelFolder(id)) ? 'ready' : 'missing', error: d?.error }
  })
}

const broadcast = () => {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('asr:models', listModels())
}

// ---- GigaAM (Russian) ----

// Russian meetings can go to GigaAM v3 instead of Whisper (docs/asr-ru.md): half the word
// errors on a Russian webinar and nothing invented over silence. It is the model Russian
// dictation uses, in the same place, so one download serves both.

/** Every GigaAM file is on disk at its full size. */
export function gigaamReady() {
  return GIGAAM_FILES.every((f) => {
    try {
      return statSync(join(modelsDir(), ...GIGAAM_DIR, f.name)).size === f.bytes
    } catch {
      return false
    }
  })
}

let gigaamDownload: { progress: number; error?: string } | null = null

export function gigaamStatus(): GigaAMStatus {
  const available = audioHelper() !== null
  if (gigaamDownload && !gigaamDownload.error) return { available, state: 'downloading', progress: gigaamDownload.progress }
  return { available, state: gigaamReady() ? 'ready' : 'missing', error: gigaamDownload?.error }
}

const broadcastGigaAM = () => {
  const status = gigaamStatus()
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('asr:gigaam', status)
}

export function prepareGigaAM() {
  if (gigaamDownload && !gigaamDownload.error) return
  const proc = spawnAudio(['prepare-gigaam', '--models-dir', modelsDir()])
  if (!proc) {
    gigaamDownload = { progress: 0, error: NOT_INSTALLED }
    return broadcastGigaAM()
  }
  gigaamDownload = { progress: 0 }
  broadcastGigaAM()
  let stderr = ''
  let last = 0
  proc.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-4000)))
  jsonLines(proc, (e) => {
    if (e.type !== 'progress' || !gigaamDownload) return
    gigaamDownload.progress = Number(e.fraction)
    if (Date.now() - last > 250) {
      last = Date.now()
      broadcastGigaAM()
    }
  })
  proc.on('exit', (code) => {
    gigaamDownload = code === 0 ? null : { progress: 0, error: `Download failed: ${lastStderrLine(stderr)}` }
    broadcastGigaAM()
  })
}

/** What the audio helper is told to use for Russian: GigaAM only once it's on disk. */
export function russianEngineFor(language: string, engine: RussianEngine): RussianEngine {
  return language === 'ru' && engine === 'gigaam' && gigaamReady() ? 'gigaam' : 'whisper'
}

/** Splits a child's stdout into JSON lines; anything that isn't JSON is log noise. */
function jsonLines(proc: ChildProcessWithoutNullStreams, onEvent: (e: Record<string, unknown>) => void) {
  let buf = ''
  proc.stdout.on('data', (d: Buffer) => {
    buf += d.toString('utf8')
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (!line.startsWith('{')) continue
      try {
        onEvent(JSON.parse(line))
      } catch {
        // ignore malformed lines
      }
    }
  })
}

const lastStderrLine = (text: string) =>
  text.trim().split('\n').pop()?.replace(/^oats-audio:\s*/, '') || 'exited unexpectedly'

export function prepareModel(id: string) {
  if (downloads.has(id) && !downloads.get(id)!.error) return
  const proc = spawnAudio(['prepare-asr', '--model', id, '--models-dir', modelsDir()])
  if (!proc) {
    downloads.set(id, { error: NOT_INSTALLED })
    broadcast()
    return
  }
  downloads.set(id, { stage: 'download', progress: 0 })
  broadcast()
  let stderr = ''
  let last = 0
  proc.stderr.on('data', (d: Buffer) => (stderr += d.toString()))
  jsonLines(proc, (e) => {
    if (e.type !== 'progress') return
    downloads.set(id, { stage: e.stage as 'download' | 'compile', progress: Number(e.fraction) })
    if (Date.now() - last > 250 || e.stage === 'compile') {
      last = Date.now()
      broadcast()
    }
  })
  proc.on('exit', (code) => {
    if (code === 0) downloads.delete(id)
    else downloads.set(id, { error: `Download failed: ${lastStderrLine(stderr)}` })
    broadcast()
  })
}

// ---- prewarm ----

// CoreML compiles a WhisperKit model for the Neural Engine on first load and caches
// the result in ~/Library/Caches/oats-audio, one folder per macOS build. A new
// oats-audio build or a macOS update misses that cache, and compiling large-v3 takes
// many minutes, so it is done at launch instead of when the next meeting starts.
// With the cache in place the same prewarm takes a few seconds.

const warmFile = () => join(app.getPath('userData'), 'asr-warm.json')
let warming: Promise<void> | null = null

/** The macOS build, e.g. 26A434, which changes with every update, unlike the version. */
function osBuild() {
  try {
    return execFileSync('/usr/sbin/sysctl', ['-n', 'kern.osversion'], { encoding: 'utf8' }).trim()
  } catch {
    return process.getSystemVersion()
  }
}

/**
 * Identifies the helper build, macOS build and model the compiled cache was made for.
 * The helper counts by its contents, not its path, so `npm run dev` and a packaged
 * copy of the same binary don't redo each other's prewarm.
 */
function warmKey(model: string) {
  const helper = audioHelper()
  if (!helper) return null
  const build = createHash('sha256').update(readFileSync(helper.command)).digest('hex')
  return `${build}|${osBuild()}|${model}`
}

export function prewarmModel(preferred: string) {
  if (audioEngine() !== 'whisperkit' || warming) return
  const model = readyModel(preferred)
  const key = model && warmKey(model)
  if (!model || !key) return
  try {
    if (readFileSync(warmFile(), 'utf8') === key) return
  } catch {
    // never warmed
  }
  const proc = spawnAudio(['prewarm-asr', '--model', model, '--models-dir', modelsDir()])
  if (!proc) return
  // It doesn't read stdin, so nothing else ends it when Oats quits; the next launch retries.
  const stop = () => proc.kill()
  app.once('will-quit', stop)
  downloads.set(model, { stage: 'compile', progress: 1 })
  broadcast()
  let stderr = ''
  proc.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-4000)))
  warming = new Promise<void>((resolve) => {
    proc.on('exit', (code) => {
      app.off('will-quit', stop)
      if (code === 0) writeFileSync(warmFile(), key)
      else console.warn(`Whisper prewarm failed: ${lastStderrLine(stderr)}`)
      downloads.delete(model)
      broadcast()
      warming = null
      resolve()
    })
  })
}

// ---- listener ----

// One long-lived `listen` per model serves meetings and dictation (Apple Silicon), so the
// model is loaded once. The meeting's language and word timings travel as a control frame
// (kind 4), so starting a meeting neither reloads the model nor interrupts dictation.

type ListenerEvent = Record<string, unknown> & { type?: string }

let listener: {
  proc: ChildProcessWithoutNullStreams
  model: string
  ready: Promise<void>
  loaded: boolean
  /** The meeting's settings last sent, `language|words|engine`. */
  meeting: string | null
  sender: Electron.WebContents | null
} | null = null

/** Dictation's events go to main/dictation.ts, everything else to the meeting window. */
let dictationEvents: ((e: ListenerEvent) => void) | null = null
/** The dictation settings last sent, replayed when the listener starts again. */
let dictationConfig: Record<string, unknown> | null = null
/** Listener exits in the last minute while dictation was on, to stop restarting a crashing one. */
let crashes: number[] = []

export function onDictationEvents(cb: (e: ListenerEvent) => void) {
  dictationEvents = cb
}

/** startListener would resolve at once: this model is already loaded and listening. */
export function listenerLoaded(model: string, _language: string, _words: boolean) {
  return !warming && !!listener && listener.loaded && listener.model === model && listener.proc.exitCode === null
}

function control(message: Record<string, unknown>) {
  sendFrame(4, 0, new TextEncoder().encode(JSON.stringify(message)).buffer as ArrayBuffer)
}

/**
 * whisperLater: the model is still being compiled by the prewarm, so the listener holds off
 * loading it until that's done (a meeting on GigaAM starts without it meanwhile).
 */
function spawnListener(model: string, whisperLater = false): Promise<void> {
  stopListener()
  if (!existsSync(modelFolder(model))) {
    return Promise.reject(new Error('Download the Whisper model in Settings → Transcription first.'))
  }
  const proc = spawnAudio([
    'listen',
    '--model',
    model,
    '--models-dir',
    modelsDir(),
    ...(whisperLater ? ['--whisper', 'later'] : [])
  ])
  if (!proc) return Promise.reject(new Error(NOT_INSTALLED))
  let stderr = ''
  proc.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-4000)))
  const current = {
    proc,
    model,
    ready: Promise.resolve(),
    loaded: false,
    meeting: null as string | null,
    sender: null as Electron.WebContents | null
  }
  current.ready = new Promise<void>((resolve, reject) => {
    jsonLines(proc, (e: ListenerEvent) => {
      if (e.type === 'ready') {
        current.loaded = true
        return resolve()
      }
      if (e.type === 'dictation-result') return settleDictation(e)
      // GigaAM couldn't load: the meeting carries on with Whisper.
      if (e.type === 'engine') return console.warn(`Russian meetings fall back to Whisper: ${String(e.message ?? '')}`)
      if (typeof e.type === 'string' && e.type.startsWith('dictation')) return dictationEvents?.(e)
      const target = current.sender
      if (target && !target.isDestroyed()) target.send('asr:event', e as AsrEvent)
    })
    proc.on('exit', () => {
      reject(new Error(`Whisper failed to start: ${lastStderrLine(stderr)}`))
      for (const [id, wait] of dictationWaits) {
        if (wait.proc !== proc) continue
        dictationWaits.delete(id)
        wait.reject(new Error(`Whisper stopped: ${lastStderrLine(stderr)}`))
      }
      if (listener !== current) return
      listener = null
      const target = current.sender
      if (stderr && target && !target.isDestroyed()) {
        target.send('asr:event', { type: 'error', message: `Whisper stopped: ${lastStderrLine(stderr)}` } satisfies AsrEvent)
      }
      if (!dictationConfig?.enabled) return
      // It crashed with dictation on: start it again, unless it keeps crashing.
      const now = Date.now()
      crashes = [...crashes.filter((t) => now - t < 60_000), now]
      const message = `Whisper stopped: ${lastStderrLine(stderr)}`
      dictationEvents?.({ type: 'dictation-status', status: 'error', message })
      if (crashes.length < 3) setTimeout(() => !listener && ensureDictationListener(model), 2000)
    })
  })
  // Dictation was on before this listener started: hand it over once the model is in.
  current.ready.then(
    () => {
      if (listener === current && dictationConfig) control(dictationConfig)
    },
    () => {}
  )
  listener = current
  if (whisperLater) {
    void warming?.then(() => {
      if (listener === current && current.proc.exitCode === null) control({ type: 'load-whisper' })
    })
  }
  return current.ready
}

/**
 * words: also return word timings for system audio, used to split lines by speaker.
 * russianEngine: a Russian meeting goes to GigaAM when it's "gigaam" and the model is on disk.
 */
export async function startListener(
  model: string,
  language: string,
  words: boolean,
  sender: Electron.WebContents,
  russianEngine: RussianEngine = 'whisper'
): Promise<void> {
  const engine = russianEngineFor(language, russianEngine)
  // Loading alongside the prewarm would compile the same model twice; the renderer
  // keeps the audio until the listener is ready. A meeting on GigaAM doesn't wait: its
  // listener is ready with GigaAM and loads Whisper after the prewarm.
  if (warming && engine !== 'gigaam') await warming
  if (!listener || listener.model !== model || listener.proc.exitCode !== null) {
    const starting = spawnListener(model, !!warming)
    // No process at all (model missing, no helper): its error says why.
    if (!listener) return starting
    starting.catch(() => {})
  }
  const current = listener
  current.sender = sender
  const meeting = `${language}|${words}|${engine}`
  if (current.meeting !== meeting) {
    current.meeting = meeting
    control({ type: 'meeting', language, wordsChannels: words ? [1] : [], russianEngine: engine })
  }
  return current.ready
}

function ensureDictationListener(model: string): Promise<void> {
  if (listener && listener.proc.exitCode === null) return listener.ready
  return spawnListener(model)
}

/**
 * Turns dictation on or off in the listener. On: starts it with `model` if no meeting
 * has started one. Off: a listener started only for dictation is stopped, freeing the model.
 */
export async function configureDictation(model: string | null, config: Record<string, unknown>) {
  dictationConfig = config
  if (!config.enabled) {
    if (!listener) return
    if (listener.sender) control(config)
    else stopListener()
    return
  }
  if (!model) throw new Error('Download a Whisper model in Settings → Transcription first.')
  if (warming) await warming
  const fresh = !listener || listener.proc.exitCode !== null
  const ready = ensureDictationListener(model)
  // A fresh listener gets the settings when it's ready (spawnListener); a running one now.
  if (!fresh) control(config)
  return ready
}

// Windows: Oats records the dictation itself (main/dictation-win.ts) and hands the clip to
// the listener, which answers with the text under the clip's id (sidecar/dictate.ts).

export interface DictationResult {
  text: string
  language: string
  engine: string
  ms: number
}

let nextDictationId = 1
const dictationWaits = new Map<
  number,
  { proc: ChildProcessWithoutNullStreams; resolve: (r: DictationResult) => void; reject: (e: Error) => void }
>()

function settleDictation(e: ListenerEvent) {
  const wait = dictationWaits.get(Number(e.id))
  if (!wait) return
  dictationWaits.delete(Number(e.id))
  if (typeof e.error === 'string') return wait.reject(new Error(e.error))
  wait.resolve({ text: String(e.text ?? ''), language: String(e.language ?? ''), engine: String(e.engine ?? ''), ms: Number(e.ms) })
}

/** Recognises a dictation (16 kHz mono) with the listener's models, ahead of a meeting's audio. */
export function recogniseDictation(samples: Float32Array): Promise<DictationResult> {
  if (!listener || listener.proc.exitCode !== null) return Promise.reject(new Error('Dictation is not running'))
  const id = nextDictationId
  nextDictationId = (nextDictationId % 0xffff_fff0) + 1
  const payload = new Uint8Array(4 + samples.byteLength)
  new DataView(payload.buffer).setUint32(0, id, true)
  payload.set(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), 4)
  const proc = listener.proc
  return new Promise<DictationResult>((resolve, reject) => {
    dictationWaits.set(id, { proc, resolve, reject })
    sendFrame(5, 0, payload.buffer)
  })
}

/** kind: 1 audio, 2 reset (new session), 3 flush (finalise open speech), 4 control (JSON), 5 dictation audio (Windows). */
export function sendFrame(kind: number, channel: number, payload?: ArrayBuffer) {
  if (!listener || listener.proc.exitCode !== null) return
  const body = payload ? Buffer.from(payload) : Buffer.alloc(0)
  const header = Buffer.alloc(6)
  header[0] = kind
  header[1] = channel
  header.writeUInt32LE(body.length, 2)
  listener.proc.stdin.write(Buffer.concat([header, body]))
}

export function stopListener() {
  if (!listener) return
  const { proc } = listener
  listener = null
  proc.stdin.end()
  // Let it drain queued finals, then make sure it is gone.
  setTimeout(() => proc.exitCode === null && proc.kill(), 15_000)
}

// ---- dictation models ----

let dictationDownload: Promise<void> | null = null

/** GigaAM and the language detector, with progress 0…1; resolves when both are on disk. */
export function prepareDictation(onProgress: (fraction: number) => void): Promise<void> {
  if (dictationDownload) return dictationDownload
  const proc = spawnAudio(['prepare-dictation', '--models-dir', modelsDir()])
  if (!proc) return Promise.reject(new Error(NOT_INSTALLED))
  let stderr = ''
  proc.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-4000)))
  jsonLines(proc, (e) => {
    if (e.type === 'progress') onProgress(Number(e.fraction))
  })
  dictationDownload = new Promise<void>((resolve, reject) => {
    proc.on('exit', (code) => {
      dictationDownload = null
      if (code === 0) resolve()
      else reject(new Error(`Download failed: ${lastStderrLine(stderr)}`))
    })
  })
  return dictationDownload
}
