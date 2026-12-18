import { BrowserWindow, ipcMain, type IpcMainEvent } from 'electron'
import { join } from 'node:path'
import {
  appCategory,
  applyRules,
  cleanDictation,
  isBrowser,
  joinDictation,
  meterLevel,
  type DictationRules
} from '../common/spelt'
import type { DictationKey } from '../common/types'
import { recogniseDictation } from './asr'
import { DictationController, type Recognised } from './spelt-controller'
import { winInput, type WinKey, type WinKeyEvent } from './winput'

// Dictation on Windows. On the Mac all of it lives in SpeltCore inside the Swift sidecar;
// here the sidecar only recognises (sidecar/dictate.ts) and Oats does the rest itself:
// the hold key, pasting and the app in front through native/winput, the microphone in a
// hidden window, and SpeltCore's state machine and text rules ported to TypeScript
// (spelt-controller.ts, common/spelt.ts). It reports to main/dictation.ts with the same
// events the Swift sidecar sends, so the pill and the history work the same.

export interface WinDictationConfig {
  enabled: boolean
  holdKey: DictationKey
  sounds: boolean
  rules: DictationRules
}

type Emit = (e: Record<string, unknown>) => void

let emit: Emit = () => {}
let config: WinDictationConfig | null = null
let engineReady = false
let controller: DictationController | null = null
let keysOn = false

/** The Mac's keys have no Windows twin: right Option is right Alt, right Command right Ctrl. */
const winKey = (key: DictationKey): WinKey => (key === 'rightCommand' ? 'rctrl' : 'ralt')

/** Whether this Windows build can dictate: the input addon loaded. */
export const winDictationAvailable = () => !!winInput()

/** The keyboard hook is in: without it the key does nothing. */
export const winKeysRunning = () => keysOn

/** The sidecar's dictation status: recognition can run. */
export function setWinEngineReady(ready: boolean) {
  engineReady = ready
  if (!ready) controller?.reset()
}

export function applyWinDictation(next: WinDictationConfig, onEvent: Emit) {
  emit = onEvent
  config = next
  const win = winInput()
  if (!win) return
  if (!next.enabled) {
    controller?.reset()
    if (keysOn) win.stopKeys()
    keysOn = false
    closeMic()
    return
  }
  controller ??= new DictationController({
    ui: {
      showRecording: (locked) => emit({ type: 'dictation-ui', ui: 'recording', locked }),
      showTranscribing: () => emit({ type: 'dictation-ui', ui: 'transcribing' }),
      hide: () => emit({ type: 'dictation-ui', ui: 'hide' }),
      flash: (text, seconds = 2.2) => emit({ type: 'dictation-ui', ui: 'flash', text, seconds })
    },
    isEngineReady: () => engineReady,
    startRecording,
    stopRecording,
    cancelRecording,
    recognise: recogniseDictation,
    deliver,
    play: (sound) => config?.sounds && micCommand({ type: 'play', sound }),
    captureEscape: (on) => win.captureEscape(on)
  })
  openMic()
  if (keysOn) {
    win.setHoldKey(winKey(next.holdKey))
    return
  }
  keysOn = win.startKeys(winKey(next.holdKey), onKey)
  if (!keysOn) emit({ type: 'dictation-status', status: 'error', message: 'Windows refused the keyboard hook', accessibility: true })
}

// ---- keys ----

let watchdog: NodeJS.Timeout | undefined
/** The last press, in the hook's clock (ms since boot) and in Date.now()'s. */
let pressedMs = 0
let pressedAt = 0

function onKey(event: WinKeyEvent, ms: number) {
  const c = controller
  if (!c) return
  switch (event) {
    case 'press':
      pressedMs = ms
      pressedAt = Date.now()
      startWatchdog()
      return c.keyPressed(ms)
    case 'release':
      clearInterval(watchdog)
      return c.keyReleased(ms)
    case 'other':
      return c.otherKeyPressed()
    case 'escape':
      c.escapePressed()
  }
}

/**
 * The hook can miss a release (Windows doesn't show it keys typed into a window run as
 * administrator). While the key is held, its real state is polled so a lost release can't
 * leave a recording running forever.
 */
function startWatchdog() {
  clearInterval(watchdog)
  let misses = 0
  watchdog = setInterval(() => {
    if (winInput()?.isKeyDown()) {
      misses = 0
      return
    }
    if (++misses < 2) return
    clearInterval(watchdog)
    controller?.keyReleased(pressedMs + (Date.now() - pressedAt))
  }, 100)
}

// ---- the microphone, in a hidden window ----

let mic: BrowserWindow | null = null
let micReady: Promise<void> | null = null
let chunks: Float32Array[] = []
let recording = false
let starting: Promise<void> | null = null
let lastLevelAt = 0
const waits = new Map<string, { resolve: () => void; reject: (e: Error) => void }>()

function micCommand(command: Record<string, unknown>) {
  if (mic && !mic.isDestroyed()) mic.webContents.send('dictation-mic:command', command)
}

function waitFor(event: 'ready' | 'started' | 'stopped', ms: number) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      waits.delete(event)
      reject(new Error(event === 'started' ? 'Микрофон не включился' : 'Микрофон не выключился'))
    }, ms)
    waits.set(event, {
      resolve: () => (clearTimeout(timer), resolve()),
      reject: (e) => (clearTimeout(timer), reject(e))
    })
  })
}

function onMicEvent(e: IpcMainEvent, event: { type: string; message?: string }) {
  if (!mic || e.sender !== mic.webContents) return
  if (event.type === 'error') {
    waits.get('started')?.reject(new Error(event.message || 'Нет доступа к микрофону'))
    waits.delete('started')
    return
  }
  waits.get(event.type)?.resolve()
  waits.delete(event.type)
}

function onMicChunk(e: IpcMainEvent, samples: Float32Array) {
  if (!mic || e.sender !== mic.webContents || !recording) return
  chunks.push(samples)
  const now = Date.now()
  // ~20 a second is plenty for the pill's bars.
  if (now - lastLevelAt >= 50) {
    lastLevelAt = now
    emit({ type: 'dictation-level', level: meterLevel(samples) })
  }
}

function openMic() {
  if (mic && !mic.isDestroyed()) return
  ipcMain.removeListener('dictation-mic:event', onMicEvent)
  ipcMain.removeListener('dictation-mic:chunk', onMicChunk)
  ipcMain.on('dictation-mic:event', onMicEvent)
  ipcMain.on('dictation-mic:chunk', onMicChunk)
  mic = new BrowserWindow({
    show: false,
    skipTaskbar: true,
    focusable: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      // A hidden window is throttled by default; it must keep up with the microphone.
      backgroundThrottling: false,
      // The start and stop sounds play with no click in this window.
      autoplayPolicy: 'no-user-gesture-required'
    }
  })
  const current = mic
  // The page says "ready" once it listens for commands.
  micReady = waitFor('ready', 15_000).catch(() => {})
  current.on('closed', () => {
    if (mic === current) {
      mic = null
      micReady = null
      recording = false
    }
  })
  if (process.env.ELECTRON_RENDERER_URL) current.loadURL(`${process.env.ELECTRON_RENDERER_URL}#dictation-mic`)
  else current.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'dictation-mic' })
}

function closeMic() {
  recording = false
  chunks = []
  if (mic && !mic.isDestroyed()) mic.destroy()
  mic = null
  micReady = null
}

async function startRecording() {
  openMic()
  chunks = []
  recording = true
  starting = (async () => {
    await micReady
    const started = waitFor('started', 5_000)
    micCommand({ type: 'start' })
    await started
  })()
  try {
    await starting
  } catch (err) {
    recording = false
    micCommand({ type: 'stop' })
    throw err
  }
}

async function stopRecording(): Promise<Float32Array> {
  await starting?.catch(() => {})
  if (!recording) return new Float32Array(0)
  const stopped = waitFor('stopped', 1_000)
  micCommand({ type: 'stop' })
  // Chunks come over the same channel as "stopped", so all of them are in once it arrives.
  await stopped.catch(() => {})
  recording = false
  const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0))
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.length
  }
  chunks = []
  return out
}

function cancelRecording() {
  recording = false
  chunks = []
  micCommand({ type: 'stop' })
}

// ---- typing ----

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Pastes through the clipboard and gives the user's clipboard back, as SpeltCore does.
 * "clipboard": Windows didn't let Ctrl+V through (a window run as administrator), so the
 * text is left on the clipboard for the user to paste.
 */
async function insert(text: string): Promise<'pasted' | 'clipboard' | 'failed'> {
  const win = winInput()!
  // Ctrl+V with right Alt still down would be AltGr+V: wait for the hands-free stop key.
  for (let i = 0; i < 30 && win.isKeyDown(); i++) await sleep(50)
  const saved = win.saveClipboard()
  if (!win.setClipboardText(text)) return 'failed'
  const ours = win.clipboardSequence()
  if (!win.paste()) return 'clipboard'
  await sleep(700)
  // Leave the clipboard alone if something else changed it meanwhile.
  if (win.clipboardSequence() === ours) win.restoreClipboard(saved)
  return 'pasted'
}

async function deliver(result: Recognised, audioSeconds: number) {
  const win = winInput()
  if (!win || !config) return
  const clean = cleanDictation(result.text)
  const focus = await win.focusInfo().catch(() => ({ secure: false, before: null }))
  const app = win.foreground()
  const category = appCategory(app?.exe, isBrowser(app?.exe) ? app?.title : null)
  // A password goes in as heard: a style or a dictionary term would change it.
  const text = clean && !focus.secure ? applyRules(clean, config.rules, category) : clean
  if (!text) {
    emit({ type: 'dictation-ui', ui: 'flash', text: 'Ничего не распознано', seconds: 2.2 })
    return
  }
  emit({ type: 'dictation-ui', ui: 'hide' })
  const outcome = await insert(joinDictation(text, focus.before))
  if (outcome === 'clipboard') emit({ type: 'dictation-ui', ui: 'flash', text: 'Текст в буфере обмена: вставьте Ctrl+V', seconds: 3 })
  if (outcome === 'failed') emit({ type: 'dictation-ui', ui: 'flash', text: 'Не удалось вставить текст', seconds: 2.2 })
  // Left on the clipboard counts: the user pastes it.
  const inserted = outcome !== 'failed'
  // Nothing typed into a password field is kept, not even its text in this message.
  if (focus.secure) return emit({ type: 'dictation-text', secure: true })
  emit({
    type: 'dictation-text',
    text,
    engine: result.engine,
    language: result.language,
    ms: result.ms,
    audioMs: Math.round(audioSeconds * 1000),
    app: app?.name,
    appId: app?.exe,
    category,
    inserted
  })
}
