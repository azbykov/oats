import { app, BrowserWindow, ipcMain, screen, type Display } from 'electron'
import { readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { IndicatorLayout, IndicatorState, IndicatorView, Theme } from '../common/types'

// The live indicator: a small capsule at the right edge of the screen while a note is being
// transcribed and the app isn't in front, like Granola's "nub" (docs/granola.md). The main window
// records, so it sends what to show, the sound level and the end of the transcript. A click
// brings the main window forward on the note; on hover the window widens to the left for the
// transcript, the capsule staying where it is. One window for the app's lifetime, hidden between
// uses. It never takes focus, and its transparent parts let clicks through to the apps below.

/** The capsule (46 × 56) against the window's right edge, and room for its shadow. */
const WIDTH = 72
const HEIGHT = 76
const CAPSULE_TOP = 10
const CAPSULE_HEIGHT = 56
/** On hover: the transcript panel beside the capsule. */
const EXPANDED_WIDTH = 400
const EXPANDED_HEIGHT = 440
const PREVIEW_MS = 6000
/** Where it first stands: its middle at 70% of the screen's height, as in Granola. */
const DEFAULT_MIDDLE = 0.7

interface Deps {
  mainWindow: () => BrowserWindow | null
  enabled: () => boolean
  theme: () => Theme
  /** A click on the capsule: the main window comes forward on the note. */
  openNote: (noteId: string) => void
}

/** Where the user left it: the screen and the window's top from the top of that screen's work area. */
interface Place {
  displayId: number
  top: number
}

let deps: Deps | null = null
let win: BrowserWindow | null = null
let state: IndicatorState | null = null
let previewUntil = 0
let previewTimer: NodeJS.Timeout | undefined
let place: Place | null | undefined
/** A drag in progress: the window's and the pointer's position when it began. */
let drag: { y: number; pointerY: number; moved: boolean } | null = null
/** Widened for the transcript: the bounds to go back to. */
let collapsed: Electron.Rectangle | null = null

const placeFile = () => join(app.getPath('userData'), 'indicator.json')

function savedPlace(): Place | null {
  if (place !== undefined) return place
  try {
    const p = JSON.parse(readFileSync(placeFile(), 'utf8'))
    place = Number.isFinite(p?.displayId) && Number.isFinite(p?.top) ? { displayId: p.displayId, top: p.top } : null
  } catch {
    place = null
  }
  return place
}

function savePlace(p: Place) {
  place = p
  writeFile(placeFile(), JSON.stringify(p)).catch((err) => console.error('Could not save where the indicator is', err))
}

/** Against the right edge of the display's work area, kept inside it top to bottom. */
function boundsAt(display: Display, top: number): Electron.Rectangle {
  const { workArea: wa } = display
  return {
    x: wa.x + wa.width - WIDTH,
    y: wa.y + Math.max(0, Math.min(Math.round(top), wa.height - HEIGHT)),
    width: WIDTH,
    height: HEIGHT
  }
}

/** The saved place; the primary screen when there is none or its screen is gone. */
function homeBounds() {
  const saved = savedPlace()
  const display = (saved && screen.getAllDisplays().find((d) => d.id === saved.displayId)) ?? screen.getPrimaryDisplay()
  return boundsAt(display, saved ? saved.top : display.workArea.height * DEFAULT_MIDDLE - HEIGHT / 2)
}

/** Settings → Preview: a recording that is going on, with something to read on hover. */
const PREVIEW: IndicatorState = {
  noteId: '',
  status: 'recording',
  running: true,
  elapsedMs: 754_000,
  at: 0,
  lines: [
    { id: 'p1', speaker: 'them', text: 'So the launch moves to the second week of March.' },
    { id: 'p2', speaker: 'me', text: 'Then the beta list has to be final by Friday.' },
    { id: 'p3', speaker: 'them', text: 'Agreed. I’ll send it around tomorrow morning.' }
  ],
  partials: { me: '', them: 'And the pricing page goes live with' }
}

function view(): IndicatorView | null {
  const theme = deps?.theme() ?? 'system'
  if (Date.now() < previewUntil) return { ...PREVIEW, at: Date.now(), theme, preview: true }
  return state && { ...state, theme, preview: false }
}

/** The main window is what the user is looking at: the indicator would only repeat it. */
function mainInFront() {
  const w = deps?.mainWindow()
  return !!w && !w.isDestroyed() && w.isVisible() && !w.isMinimized() && w.isFocused()
}

function createWindow() {
  const w = new BrowserWindow({
    ...homeBounds(),
    // NSPanel on macOS: shows over full-screen apps without activating the app.
    ...(process.platform === 'darwin' ? { type: 'panel', hiddenInMissionControl: true } : {}),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true
    }
  })
  w.setAlwaysOnTop(true, 'screen-saver')
  // As with the meeting card (pill.ts): without skipTransformProcessType the app can lose its Dock icon.
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  w.setIgnoreMouseEvents(true, { forward: true })
  w.on('closed', () => {
    if (win === w) win = null
  })
  if (process.env.ELECTRON_RENDERER_URL) w.loadURL(`${process.env.ELECTRON_RENDERER_URL}#indicator`)
  else w.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'indicator' })
  return w
}

/** Shows, updates or hides the indicator after anything it depends on changed. */
export function refreshIndicator() {
  if (!deps) return
  const v = view()
  const show = !!v && (v.preview || (deps.enabled() && !mainInFront()))
  if (!show) {
    if (win && !win.isDestroyed() && win.isVisible()) {
      expand(false)
      win.hide()
    }
    drag = null
    return
  }
  if (!win || win.isDestroyed()) win = createWindow()
  win.webContents.send('indicator:view', v)
  if (win.isVisible()) return
  win.setBounds(homeBounds())
  // Until the pointer is over the capsule, clicks pass through to the apps below.
  win.setIgnoreMouseEvents(true, { forward: true })
  if (win.webContents.isLoading()) win.once('ready-to-show', () => refreshIndicator())
  else win.showInactive()
}

/** The main window's state; null when there is nothing to show (or the window is gone). */
export function setIndicatorState(next: IndicatorState | null) {
  state = next
  refreshIndicator()
}

/** Settings → Preview: a made-up recording for a few seconds, even while the app is in front. */
export function previewIndicator() {
  previewUntil = Date.now() + PREVIEW_MS
  clearTimeout(previewTimer)
  previewTimer = setTimeout(refreshIndicator, PREVIEW_MS + 50)
  refreshIndicator()
}

function fromIndicator(e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
  return !!win && !win.isDestroyed() && e.sender === win.webContents
}

function sendLayout(layout: IndicatorLayout) {
  if (win && !win.isDestroyed()) win.webContents.send('indicator:layout', layout)
}

/**
 * Widens the window to the left and up and down for the transcript, the capsule staying where it
 * is on screen; or narrows it back to the capsule.
 */
function expand(open: boolean) {
  if (!win || win.isDestroyed()) return
  if (open && !collapsed && !drag) {
    const c = win.getBounds()
    const { workArea: wa } = screen.getDisplayMatching(c)
    const middle = c.y + CAPSULE_TOP + CAPSULE_HEIGHT / 2
    const height = Math.min(EXPANDED_HEIGHT, wa.height)
    const y = Math.max(wa.y, Math.min(Math.round(middle - height / 2), wa.y + wa.height - height))
    collapsed = c
    win.setBounds({ x: c.x + c.width - EXPANDED_WIDTH, y, width: EXPANDED_WIDTH, height })
    sendLayout({ expanded: true, capsuleTop: c.y + CAPSULE_TOP - y })
  } else if (!open && collapsed) {
    win.setBounds(collapsed)
    collapsed = null
    sendLayout({ expanded: false, capsuleTop: CAPSULE_TOP })
  }
}

function onDrag(phase: 'start' | 'move' | 'end') {
  if (!win || win.isDestroyed()) return
  const pointer = screen.getCursorScreenPoint()
  if (phase === 'start') {
    expand(false)
    drag = { y: win.getBounds().y, pointerY: pointer.y, moved: false }
    return
  }
  if (!drag) return
  // Up and down along the right edge; the screen is the one the pointer is on.
  const display = screen.getDisplayNearestPoint(pointer)
  const top = drag.y + pointer.y - drag.pointerY - display.workArea.y
  if (phase === 'move') {
    drag.moved = true
    win.setBounds(boundsAt(display, top))
    return
  }
  if (drag.moved) savePlace({ displayId: display.id, top: win.getBounds().y - display.workArea.y })
  drag = null
}

/** Screens added, removed or resized: back to its place, inside the screen. */
function onDisplaysChanged() {
  if (!win || win.isDestroyed() || !win.isVisible() || drag) return
  expand(false)
  win.setBounds(homeBounds())
}

export function initIndicator(d: Deps) {
  deps = d
  ipcMain.handle('indicator:get', () => view())
  ipcMain.on('indicator:state', (e, next: IndicatorState | null) => {
    if (e.sender === deps?.mainWindow()?.webContents) setIndicatorState(next)
  })
  ipcMain.on('indicator:level', (e, level: number) => {
    if (e.sender === deps?.mainWindow()?.webContents && win && !win.isDestroyed() && win.isVisible())
      win.webContents.send('indicator:level', level)
  })
  ipcMain.on('indicator:open', (e) => {
    if (fromIndicator(e) && state && Date.now() >= previewUntil) deps?.openNote(state.noteId)
  })
  ipcMain.on('indicator:expand', (e, open: boolean) => {
    if (fromIndicator(e)) expand(open)
  })
  ipcMain.on('indicator:drag', (e, phase: 'start' | 'move' | 'end') => {
    if (fromIndicator(e)) onDrag(phase)
  })
  screen.on('display-added', onDisplaysChanged)
  screen.on('display-removed', onDisplaysChanged)
  screen.on('display-metrics-changed', onDisplaysChanged)
}
