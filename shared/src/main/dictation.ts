import { BrowserWindow, ipcMain, screen, shell, systemPreferences } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { DictationPillView, DictationStatus, Settings, Theme } from '../common/types'
import * as asr from './asr'
import { applyWinDictation, setWinEngineReady, winDictationAvailable, winKeysRunning } from './dictation-win'
import { audioEngine, audioHelper } from './sidecar'
import * as silo from './silo'

// Dictation: hold a key, speak, and the text is typed where the cursor is. The engine is
// SpeltCore (native/spelt), the same as the standalone Spelt app, running inside
// `oats-audio listen` next to the meeting model (asr.ts), so Whisper is loaded once.
// Russian goes to GigaAM. This module turns it on and off from settings, downloads what
// it needs, draws the pill (the sidecar only says what to show) and keeps the history of
// what was typed, in the encrypted database. The dictionary, replacements and styles are
// passed on with the settings: SpeltCore applies them before it types.
// On Windows SpeltCore can't run: the Node sidecar only recognises, and dictation-win.ts
// does the keys, the microphone and typing, reporting here with the same events.

interface Deps {
  settings: () => Settings
  theme: () => Theme
}

let deps: Deps | null = null
let status: DictationStatus = { available: false, state: 'off', accessibility: false }
let applied = ''

const windows = process.platform === 'win32'
const available = () =>
  !!audioHelper() &&
  ((process.platform === 'darwin' && audioEngine() === 'whisperkit') || (windows && winDictationAvailable()))
// Windows asks no permission for a keyboard hook or for typing.
const trusted = () => windows || (process.platform === 'darwin' && systemPreferences.isTrustedAccessibilityClient(false))

/** To every window but the pill. */
function broadcast(channel: string, ...args: unknown[]) {
  for (const w of BrowserWindow.getAllWindows()) {
    if (w !== pill && !w.isDestroyed()) w.webContents.send(channel, ...args)
  }
}

function setStatus(next: Partial<DictationStatus>) {
  status = { ...status, ...next, available: available() }
  broadcast('dictation:status', status)
}

export function initDictation(d: Deps) {
  deps = d
  status = { available: available(), state: 'off', accessibility: trusted() }
  asr.onDictationEvents(onEvent)
  ipcMain.handle('dictation:status', () => ({ ...status, accessibility: status.accessibility || trusted() }))
  ipcMain.on('dictation:download', () => download())
  ipcMain.on('dictation:accessibility', () => {
    // Adds Oats to the list in System Settings and asks to allow it.
    if (!systemPreferences.isTrustedAccessibilityClient(true)) {
      shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility')
    }
  })
  ipcMain.handle('dictation-pill:get', () => view)
  ipcMain.handle('dictation:history', async (_e, limit?: number) => {
    await prune()
    return silo.listDictations(limit)
  })
  ipcMain.handle('dictation:history-delete', async (_e, ids?: string[]) => {
    await silo.deleteDictations(ids)
    broadcast('dictation:history-changed')
  })
  applyDictation()
}

/** Settings changed (or the app started): pass them on if dictation's part changed. */
export function applyDictation() {
  if (!deps) return
  const s = deps.settings()
  if (s.dictationHistoryDays !== historyDays) {
    historyDays = s.dictationHistoryDays
    prune().then(() => broadcast('dictation:history-changed'), () => {})
  }
  const config = {
    type: 'dictation',
    enabled: s.dictation && available(),
    holdKey: s.dictationKey,
    language: s.dictationLanguage,
    russianEngine: 'gigaam',
    sounds: s.dictationSounds,
    rules: {
      dictionary: s.dictationDictionary
        .filter((t) => t.term.trim())
        .map((t) => ({ term: t.term.trim(), heardAs: t.heardAs.map((h) => h.trim()).filter(Boolean) })),
      replacements: s.dictationReplacements.filter((r) => r.say.trim() && r.text).map((r) => ({ say: r.say.trim(), text: r.text })),
      styles: s.dictationStyles
    }
  }
  const key = `${JSON.stringify(config)}|${s.whisperModel}`
  if (key === applied) return
  applied = key
  if (windows) {
    applyWinDictation(
      { enabled: config.enabled, holdKey: s.dictationKey, sounds: s.dictationSounds, rules: config.rules },
      onEvent
    )
  }
  if (!config.enabled) {
    setStatus({ state: 'off', message: undefined, progress: undefined })
    hidePill()
    asr.configureDictation(null, config).catch(() => {})
    return
  }
  if (status.state === 'off' || status.state === 'error') setStatus({ state: 'starting', message: undefined })
  asr.configureDictation(asr.readyModel(s.whisperModel), config).catch((err: Error) => {
    setStatus({ state: 'error', message: err.message })
  })
}

function download() {
  if (status.state === 'downloading') return
  setStatus({ state: 'downloading', progress: 0, message: undefined })
  asr
    .prepareDictation((progress) => setStatus({ state: 'downloading', progress }))
    .then(() => {
      setStatus({ state: 'starting', progress: undefined })
      // Send the settings again: the listener now finds the models.
      applied = ''
      applyDictation()
    })
    .catch((err: Error) => setStatus({ state: 'error', message: err.message, progress: undefined }))
}

function onEvent(e: Record<string, unknown>) {
  switch (e.type) {
    case 'dictation-status': {
      const accessibility = e.accessibility === true
      let state = e.status as DictationStatus['state']
      if (state === 'off' && deps?.settings().dictation) return
      if (windows) {
        setWinEngineReady(state === 'ready')
        if (state === 'ready' && !winKeysRunning()) {
          state = 'error'
          e = { ...e, message: 'Windows refused the keyboard hook: the dictation key can’t be heard.' }
        }
      }
      setStatus({
        state: state === 'missing' && status.state === 'downloading' ? 'downloading' : state,
        message: typeof e.message === 'string' ? e.message : undefined,
        accessibility
      })
      return
    }
    case 'dictation-ui':
      if (e.ui === 'recording') showPill({ mode: 'recording', locked: e.locked === true })
      else if (e.ui === 'transcribing') showPill({ mode: 'transcribing' })
      else if (e.ui === 'flash') {
        showPill({ mode: 'message', text: String(e.text ?? '') })
        hidePill(Number(e.seconds ?? 2.2) * 1000)
      } else hidePill()
      return
    case 'dictation-level':
      if (pill && !pill.isDestroyed()) pill.webContents.send('dictation-pill:level', Number(e.level))
      return
    case 'dictation-text':
      // Nothing typed into a password field is kept (the sidecar doesn't even send the text).
      if (e.inserted !== false && e.secure !== true) record(e).catch((err) => console.error('Could not save the dictation', err))
      return
  }
}

// ---- the history ----

let historyDays: number | null | undefined

const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

async function record(e: Record<string, unknown>) {
  if (!deps || deps.settings().dictationHistoryDays === 0 || !text(e.text)) return
  await silo.addDictation({
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    text: String(e.text),
    language: text(e.language),
    engine: text(e.engine),
    audioMs: number(e.audioMs),
    app: text(e.app),
    appId: text(e.appId)
  })
  await prune()
  broadcast('dictation:history-changed')
}

/** Drops what is older than the user keeps; with "Don't keep", everything. */
async function prune() {
  const days = deps?.settings().dictationHistoryDays
  if (days === null || days === undefined) return
  await silo.pruneDictations(new Date(Date.now() - days * 24 * 3600_000).toISOString())
}

// ---- the pill ----

// A capsule at the bottom centre of the screen with the pointer, like Spelt's. It never
// takes focus (the text goes to the app in front) and lets every click through.

const WIDTH = 320
const HEIGHT = 64

let pill: BrowserWindow | null = null
let view: (DictationPillView & { theme: Theme }) | null = null
let hideTimer: NodeJS.Timeout | undefined

function showPill(next: DictationPillView) {
  clearTimeout(hideTimer)
  view = { ...next, theme: deps?.theme() ?? 'system' }
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const bounds = {
    x: Math.round(workArea.x + workArea.width / 2 - WIDTH / 2),
    y: workArea.y + workArea.height - HEIGHT - 12,
    width: WIDTH,
    height: HEIGHT
  }
  if (pill && !pill.isDestroyed()) {
    pill.setBounds(bounds)
    pill.webContents.send('dictation-pill:view', view)
    if (!pill.isVisible()) pill.showInactive()
    return
  }
  pill = new BrowserWindow({
    ...bounds,
    ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true
    }
  })
  pill.setAlwaysOnTop(true, 'screen-saver')
  pill.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  pill.setIgnoreMouseEvents(true)
  pill.once('ready-to-show', () => view && pill?.showInactive())
  pill.on('closed', () => (pill = null))
  if (process.env.ELECTRON_RENDERER_URL) pill.loadURL(`${process.env.ELECTRON_RENDERER_URL}#dictation`)
  else pill.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'dictation' })
}

function hidePill(afterMs = 0) {
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => {
    view = null
    if (pill && !pill.isDestroyed()) pill.hide()
  }, afterMs)
}
