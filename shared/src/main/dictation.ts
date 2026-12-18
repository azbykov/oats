import { BrowserWindow, ipcMain, screen, shell, systemPreferences } from 'electron'
import { join } from 'node:path'
import type { DictationPillView, DictationStatus, Settings, Theme } from '../common/types'
import * as asr from './asr'
import { audioEngine, audioHelper } from './sidecar'

// Dictation: hold a key, speak, and the text is typed where the cursor is. The engine is
// SpeltCore (native/spelt), the same as the standalone Spelt app, running inside
// `oats-audio listen` next to the meeting model (asr.ts), so Whisper is loaded once.
// Russian goes to GigaAM. This module turns it on and off from settings, downloads what
// it needs, and draws the pill: the sidecar only says what to show.

interface Deps {
  settings: () => Settings
  theme: () => Theme
}

let deps: Deps | null = null
let status: DictationStatus = { available: false, state: 'off', accessibility: false }
let applied = ''

const available = () => process.platform === 'darwin' && audioEngine() === 'whisperkit' && !!audioHelper()
const trusted = () => process.platform === 'darwin' && systemPreferences.isTrustedAccessibilityClient(false)

function setStatus(next: Partial<DictationStatus>) {
  status = { ...status, ...next, available: available() }
  for (const w of BrowserWindow.getAllWindows()) {
    if (w !== pill) w.webContents.send('dictation:status', status)
  }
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
  ipcMain.on('dictation:preview', () => preview())
  applyDictation()
}

/** Settings changed (or the app started): pass them on if dictation's part changed. */
export function applyDictation() {
  if (!deps) return
  const s = deps.settings()
  const config = {
    type: 'dictation',
    enabled: s.dictation && available(),
    holdKey: s.dictationKey,
    language: s.dictationLanguage,
    russianEngine: 'gigaam',
    sounds: s.dictationSounds
  }
  const key = `${JSON.stringify(config)}|${s.whisperModel}`
  if (key === applied) return
  applied = key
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
      const state = e.status as DictationStatus['state']
      if (state === 'off' && deps?.settings().dictation) return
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
  }
}

// ---- the pill ----

/** What a dictation looks like, without the key or the microphone: from the settings page. */
function preview() {
  showPill({ mode: 'recording', locked: false })
  const started = Date.now()
  const levels = setInterval(() => {
    if (pill && !pill.isDestroyed()) pill.webContents.send('dictation-pill:level', 0.3 + 0.5 * Math.abs(Math.sin((Date.now() - started) / 180)))
  }, 50)
  setTimeout(() => {
    clearInterval(levels)
    showPill({ mode: 'transcribing' })
  }, 2000)
  setTimeout(() => {
    showPill({ mode: 'message', text: 'The text goes where the cursor is' })
    hidePill(2200)
  }, 3000)
}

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
