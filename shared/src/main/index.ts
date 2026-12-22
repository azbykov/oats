import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  powerMonitor,
  session,
  shell
} from 'electron'
import { loginItem, openLoginItemSettings, setLoginItem } from './login-item'
import { setMenuBarMeeting } from './menubar'
import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type {
  AccountProvider,
  AiStreamEvent,
  ChatRequest,
  DataOp,
  EnhanceRequest,
  FolderRequest,
  MeetingApp,
  MeetingStart,
  NotionSaveRequest,
  PermissionKind,
  PillAction,
  RecordingMeta,
  Settings,
  Theme
} from '../common/types'
import {
  configuredProviders,
  connectAccount,
  disconnectAccount,
  listAccounts,
  setAppPassword,
  resetCalendarChoices,
  setCalendarEnabled
} from './accounts'
import { abort, chat, classify, enhance, lastSent, listOpenAIModels } from './ai'
import { cliStatus, listCodexModels, type CliKind } from './ai-cli'
import * as asr from './asr'
import { fetchCalendar } from './calendar'
import {
  connectNotion,
  disconnectIntegration,
  integrationProviders,
  listIntegrations,
  notionPage,
  notionParents,
  saveToNotion,
  setNotionParent
} from './integrations'
import { applyDictation, initDictation } from './dictation'
import { initIndicator, previewIndicator, refreshIndicator, setIndicatorState } from './indicator'
import { claimInstance, otherInstance } from './instance'
import { activeMeetingApps, callMicInputs, followCallMic, setMeetingDetection, type MeetingHandlers } from './meetings'
import { cancelAuthorization } from './oauth'
import { product } from './product'
import { openPermissionSettings, permissionStatus, requestPermission } from './permissions'
import { closeMeetingPill, initMeetingPill, showMeetingPill } from './pill'
import * as recordings from './recordings'
import { audioHelper } from './sidecar'
import {
  applyOps,
  closeSilo,
  loadData,
  searchChats,
  searchNotes,
  startSilo,
  state as data,
  unlockSecrets,
  updateSettings
} from './silo'
import {
  downloadSemanticModel,
  forgetNote,
  initSemantic,
  removeSemanticModel,
  semanticSearch,
  semanticStatus,
  touchNotes
} from './semantic'
import { checkForUpdatesNow, installUpdate, startUpdateChecks, updateState } from './updates'

// Lets a second copy (or a test run) keep its data separate.
if (process.env.OATS_USER_DATA) app.setPath('userData', process.env.OATS_USER_DATA)

// Links with the app's own scheme (oats://) bring it to the front; the browser tab that
// finishes a sign-in opens one (oauth.ts). An unpackaged run (npm run dev) registers
// Electron with the app's path as its argument.
if (process.defaultApp) {
  if (process.argv[1]) app.setAsDefaultProtocolClient(product.protocol, process.execPath, [resolve(process.argv[1])])
} else {
  app.setAsDefaultProtocolClient(product.protocol)
}
// On Windows a link starts a second copy, which hands over to this one and quits.
// The lock lives in userData, so OATS_USER_DATA copies still run side by side.
const locked = app.requestSingleInstanceLock()
if (!locked) app.quit()
// The lock can miss a running copy on macOS (instance.ts). Exit before this one saves anything.
const otherCopy = locked ? otherInstance() : null
if (otherCopy) {
  app.whenReady().then(() => {
    dialog.showMessageBoxSync({
      type: 'warning',
      message: `${product.name} is already open`,
      detail: `Another copy is running from ${otherCopy}. Quit it first: both copies would write the same notes.`
    })
    app.exit(0)
  })
} else if (locked) {
  claimInstance()
}

const { features } = product

let win: BrowserWindow | null = null
// Packaged apps take their icon from the bundle / exe; in dev Electron would show its own,
// so set a violet variant that also tells a dev run apart from the installed app.
const devIcon = app.isPackaged ? undefined : join(app.getAppPath(), 'resources/icon-dev.png')

// Core Audio Tap (macOS 14.2+) captures system audio without screen recording:
// only the "System Audio Recording" permission is needed and no video is captured.
// Notion's desktop app enables the same Chromium feature for its meeting notes.
const coreAudioTap = (() => {
  if (process.platform !== 'darwin') return false
  const [major, minor] = process.getSystemVersion().split('.').map(Number)
  return major > 14 || (major === 14 && minor >= 2)
})()
if (coreAudioTap) app.commandLine.appendSwitch('enable-features', 'MacCatapLoopbackAudioForScreenShare')

const BG = { light: '#fcfcf8', dark: '#1e1e1e' }
const TITLE_BAR_HEIGHT = 52

// Windows draws its own minimize/maximize/close buttons over the hidden title bar.
const titleBarOverlay = (): Electron.TitleBarOverlay => ({
  height: TITLE_BAR_HEIGHT,
  color: '#00000000',
  symbolColor: nativeTheme.shouldUseDarkColors ? '#e8e8e3' : '#3b3b38'
})

function applyTheme(theme: Theme) {
  nativeTheme.themeSource = theme
  syncWindowColors()
}

function syncWindowColors() {
  if (!win || win.isDestroyed()) return
  win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? BG.dark : BG.light)
  if (process.platform !== 'darwin') win.setTitleBarOverlay(titleBarOverlay())
}

function createWindow() {
  applyTheme(data.settings.theme)
  win = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 760,
    minHeight: 520,
    show: false,
    title: product.name,
    icon: devIcon,
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 18 } }
      : { titleBarStyle: 'hidden', titleBarOverlay: titleBarOverlay() }),
    backgroundColor: nativeTheme.shouldUseDarkColors ? BG.dark : BG.light,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true
    }
  })
  win.once('ready-to-show', () => win?.show())
  // The live indicator shows only while this window isn't in front.
  const refresh = () => refreshIndicator()
  win.on('focus', refresh).on('blur', refresh).on('show', refresh).on('hide', refresh)
  win.on('minimize', refresh).on('restore', refresh)
  // Recording lives in this window: when it goes, so does what the indicator showed.
  const w = win
  w.on('closed', () => {
    if (win === w) win = null
    setIndicatorState(null)
  })
  w.webContents.on('render-process-gone', () => setIndicatorState(null))
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

function setupMedia() {
  // getDisplayMedia (system audio) is gated by "display-capture", not "media".
  const allowed = new Set(['media', 'display-capture', 'clipboard-sanitized-write'])
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(allowed.has(permission)))
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission))
  // System audio: an audio-only getDisplayMedia() is answered with loopback of
  // everything the computer plays — Core Audio Tap on macOS 14.2+, WASAPI
  // loopback of the default output device on Windows. Older macOS falls back to
  // ScreenCaptureKit, which needs a screen source (and Screen Recording
  // permission) alongside the loopback audio.
  session.defaultSession.setDisplayMediaRequestHandler(
    async (req, cb) => {
      if ((coreAudioTap || process.platform === 'win32') && !req.videoRequested) {
        cb({ audio: 'loopback' })
        return
      }
      try {
        const [screen] = await desktopCapturer.getSources({ types: ['screen'] })
        cb({ video: screen, audio: 'loopback' })
      } catch (err) {
        console.error('System audio capture unavailable', err)
        cb({})
      }
    },
    { useSystemPicker: false }
  )
}

/** Bring Oats forward and run something in its window once it is ready. */
function withMainWindow(fn: (w: BrowserWindow) => void) {
  if (!win || win.isDestroyed()) {
    createWindow()
    win!.webContents.once('did-finish-load', () => fn(win!))
  } else {
    fn(win)
  }
  win?.show()
  win?.focus()
}

function onPillAction(app: MeetingApp, action: PillAction) {
  if (action.type === 'take-notes') {
    withMainWindow((w) => w.webContents.send('meeting:start', { app, templateId: action.templateId } satisfies MeetingStart))
  } else if (app.bundleId === 'preview') {
    // the settings preview has nothing to ignore
  } else if (action.type === 'ignore-app' && win && !win.isDestroyed()) {
    // The renderer owns the data, so it records the change and saves it back.
    win.webContents.send('meeting:ignore', app)
  } else if (action.type === 'ignore-app') {
    saveSettings({ ignoredMeetingApps: [...(data.settings.ignoredMeetingApps ?? []), app.bundleId] })
  }
}

// When Oats is in front, the in-app banner offers notes; otherwise the floating card does.
const meetingHandlers: MeetingHandlers = {
  isIgnored: (bundleId) => (data.settings.ignoredMeetingApps ?? []).includes(bundleId),
  // Also while Oats is in front: the window no longer has its own "call detected" banner.
  onDetected: (app) => showMeetingPill(app),
  onEnded: (app) => closeMeetingPill(app.bundleId)
}

/** A settings change made by the main process itself. */
function saveSettings(patch: Partial<Settings>) {
  updateSettings(patch).catch((err) => console.error('Failed to save settings', err))
}

function setupMenu() {
  const send = (channel: string) => () => win?.webContents.send(channel)
  const checkForUpdates: Electron.MenuItemConstructorOptions = {
    label: 'Check for Updates…',
    click: () => void checkForUpdatesNow(win && !win.isDestroyed() ? win : undefined)
  }
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin'
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              checkForUpdates,
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' }
            ]
          } satisfies Electron.MenuItemConstructorOptions
        ]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Note', accelerator: 'CmdOrCtrl+N', click: send('menu:new-note') },
        { label: 'Search', accelerator: 'CmdOrCtrl+K', click: send('menu:search') },
        { label: 'Focus Mode', accelerator: 'CmdOrCtrl+Shift+F', click: send('menu:focus') },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: send('menu:settings') },
        { type: 'separator' },
        process.platform === 'darwin' ? { role: 'close' } : { role: 'quit' }
      ]
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
    ...(process.platform === 'darwin' ? [] : [{ role: 'help', submenu: [checkForUpdates] } satisfies Electron.MenuItemConstructorOptions])
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function setupIpc() {
  ipcMain.handle('data:load', () => loadData())
  ipcMain.on('data:apply', async (_e, ops: DataOp[]) => {
    const before = data.settings
    try {
      await applyOps(ops)
    } catch (err) {
      console.error('Failed to save changes', err)
      return
    }
    for (const op of ops) {
      if (op.type === 'note-delete') forgetNote(op.id)
      else if (op.type === 'note') touchNotes([op.note.id])
      else if ('noteId' in op) touchNotes([op.noteId])
    }
    if (data.settings.theme !== before.theme) applyTheme(data.settings.theme)
    if (data.settings.detectMeetings !== before.detectMeetings)
      setMeetingDetection(data.settings.detectMeetings, meetingHandlers)
    if (data.settings.liveIndicator !== before.liveIndicator) refreshIndicator()
    applyDictation()
  })
  ipcMain.handle('data:search', (_e, query: string) => searchNotes(query))
  ipcMain.handle('data:search-chats', (_e, query: string) => searchChats(query))
  ipcMain.handle('semantic:status', () => semanticStatus())
  ipcMain.on('semantic:download', () => downloadSemanticModel())
  ipcMain.on('semantic:remove', () => removeSemanticModel())
  ipcMain.handle('semantic:search', (_e, query: string, noteIds?: string[], limit?: number) =>
    semanticSearch(query, noteIds, limit).catch((err) => {
      console.error('Semantic search failed', err)
      return null
    })
  )

  const emitTo = (sender: Electron.WebContents, id: string) => (ev: AiStreamEvent) => {
    if (!sender.isDestroyed()) sender.send('ai:event', id, ev)
  }
  ipcMain.handle('ai:enhance', (e, id: string, req: EnhanceRequest) => {
    enhance(id, data.settings, req, emitTo(e.sender, id))
  })
  ipcMain.handle('ai:chat', (e, id: string, req: ChatRequest) => {
    chat(id, data.settings, req, emitTo(e.sender, id))
  })
  ipcMain.handle('ai:classify', (_e, req: FolderRequest) => classify(data.settings, req))
  ipcMain.on('ai:abort', (_e, id: string) => abort(id))
  // What the user sees of the anonymizer; without one there is nothing to answer.
  const { guard } = product
  if (guard) {
    ipcMain.handle('names:unsure', (_e, text: string) => guard.unsure(text))
    ipcMain.handle('names:forms', (_e, words: string[]) => guard.forms(words))
    ipcMain.handle('names:last-sent', () => lastSent())
  }
  ipcMain.handle('ai:openai-models', () => listOpenAIModels(data.settings.openaiApiKey).catch(() => []))
  ipcMain.handle('ai:cli-status', (_e, kind: CliKind) => cliStatus(kind))
  ipcMain.handle('ai:codex-models', () => listCodexModels())

  ipcMain.handle('asr:models', () => asr.listModels())
  ipcMain.on('asr:prepare', (_e, id: string) => asr.prepareModel(id))
  ipcMain.handle('asr:gigaam', () => asr.gigaamStatus())
  ipcMain.on('asr:prepare-gigaam', () => asr.prepareGigaAM())
  ipcMain.handle('asr:start', (e, model: string, language: string, words: boolean) => {
    recordings.yieldToLive()
    return asr.startListener(model, language, words, e.sender, data.settings.russianEngine)
  })
  ipcMain.handle('asr:loaded', (_e, model: string, language: string, words: boolean) =>
    asr.listenerLoaded(model, language, words)
  )
  ipcMain.on('asr:frame', (_e, kind: number, channel: number, pcm?: ArrayBuffer) => asr.sendFrame(kind, channel, pcm))

  ipcMain.handle('native:available', () => audioHelper() !== null)
  ipcMain.on('rec:begin', (_e, meta: RecordingMeta) => recordings.begin(meta))
  ipcMain.on('rec:chunk', (_e, id: string, pcm: ArrayBuffer) => recordings.append(id, pcm))
  ipcMain.handle('rec:finish', (_e, id: string) => recordings.finish(id))
  ipcMain.handle('rec:diarize', (_e, id: string, maxSpeakers?: number) => recordings.diarize(id, maxSpeakers))
  ipcMain.handle('rec:transcribe', (_e, id: string, words: boolean) =>
    recordings.transcribe(id, data.settings.whisperModel, data.settings.language, words, data.settings.russianEngine)
  )
  ipcMain.handle('rec:remove', (_e, id: string) => recordings.remove(id))
  ipcMain.handle('rec:leftovers', () => recordings.leftovers())

  ipcMain.handle('meeting:active', () => activeMeetingApps())
  ipcMain.on('mic:follow', (_e, on: boolean) => followCallMic(on))
  ipcMain.handle('mic:call-inputs', () => callMicInputs())
  // Settings → "Preview" shows the card without waiting for a real call.
  ipcMain.on('meeting:preview', () => showMeetingPill({ bundleId: 'preview', name: 'Zoom', browser: false }))
  ipcMain.on('indicator:preview', () => previewIndicator())
  // The floating windows (meeting card, live indicator) catch the mouse only over what they draw.
  ipcMain.on('window:ignore-mouse', (e, ignore: boolean) => {
    const w = BrowserWindow.fromWebContents(e.sender)
    if (w && w !== win) w.setIgnoreMouseEvents(ignore, { forward: true })
  })

  ipcMain.handle('calendar:events', () => fetchCalendar(data.settings.icsUrl))

  ipcMain.handle('accounts:list', () => listAccounts())
  ipcMain.handle('accounts:providers', () => configuredProviders())
  ipcMain.handle('accounts:connect', (_e, provider: AccountProvider) => connectAccount(provider))
  // Stops a sign-in in progress: an account's or Notion's.
  ipcMain.on('accounts:cancel', () => cancelAuthorization())
  ipcMain.handle('accounts:disconnect', (_e, id: string) => disconnectAccount(id))
  ipcMain.handle('accounts:app-password', (_e, id: string, password: string) => setAppPassword(id, password))
  ipcMain.handle('accounts:set-calendar', (_e, id: string, calendarId: string, enabled: boolean) =>
    setCalendarEnabled(id, calendarId, enabled)
  )
  ipcMain.handle('accounts:reset-calendars', () => resetCalendarChoices())
  ipcMain.on('menubar:meeting', (_e, text: string | null) =>
    setMenuBarMeeting(text, () => withMainWindow((w) => w.webContents.send('menu:home')))
  )

  // What an app leaves out (Product.features) has no handlers at all; its window doesn't ask.
  if (features.notion) {
    ipcMain.handle('integrations:list', () => listIntegrations())
    ipcMain.handle('integrations:providers', () => integrationProviders())
    ipcMain.handle('integrations:disconnect', (_e, id: string) => disconnectIntegration(id))
    ipcMain.handle('notion:connect', () => connectNotion())
    ipcMain.handle('notion:parents', () => notionParents())
    ipcMain.handle('notion:set-parent', (_e, pageId: string) => setNotionParent(pageId))
    ipcMain.handle('notion:save', (_e, req: NotionSaveRequest) => saveToNotion(req))
    ipcMain.handle('notion:page', (_e, noteId: string) => notionPage(noteId))
  }

  ipcMain.handle('login-item:get', () => loginItem())
  ipcMain.handle('login-item:set', (_e, open: boolean) => setLoginItem(open))
  ipcMain.on('login-item:open-settings', () => openLoginItemSettings())
  ipcMain.handle('media:system-audio-mode', () =>
    process.platform === 'win32' ? 'loopback' : coreAudioTap ? 'tap' : 'screen'
  )
  ipcMain.handle('permissions:status', () => permissionStatus(coreAudioTap))
  ipcMain.handle('permissions:request', (_e, kind: PermissionKind) => requestPermission(kind, coreAudioTap))
  ipcMain.on('permissions:open', (_e, kind: PermissionKind) => openPermissionSettings(kind))

  ipcMain.handle('export:markdown', async (_e, name: string, markdown: string) => {
    if (!win) return false
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: `${name.replace(/[/\\?%*:|"<>]/g, '-') || 'Untitled'}.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }]
    })
    if (canceled || !filePath) return false
    await writeFile(filePath, markdown, 'utf8')
    return true
  })
  ipcMain.handle('clipboard:read-text', () => clipboard.readText())
  ipcMain.on('open-external', (_e, url: string) => {
    if (/^(https?:\/\/|mailto:)/.test(url)) shell.openExternal(url)
  })
  ipcMain.handle('update:get', () => updateState())
  ipcMain.on('update:install', () => installUpdate())
}

app.setName(product.name)
app.whenReady().then(async () => {
  // A second copy is on its way out (above) and must not touch the database.
  if (!locked || otherCopy) return
  if (devIcon) app.dock?.setIcon(devIcon)
  try {
    await startSilo()
  } catch (err) {
    console.error('Could not open the database', err)
    dialog.showMessageBoxSync({
      type: 'error',
      message: `${product.name} couldn’t open your notes`,
      detail: `${err instanceof Error ? err.message : String(err)}\n\nNothing was changed: the notes are still in ${join(app.getPath('userData'), 'oats.db')}.`
    })
    app.exit(1)
    return
  }
  // API keys come out of the keychain before anything reads the settings.
  await unlockSecrets().catch((err) => console.error('Could not unlock the saved API keys', err))
  if (asr.knownModel(data.settings.whisperModel) !== data.settings.whisperModel)
    saveSettings({ whisperModel: asr.knownModel(data.settings.whisperModel) })
  setupMedia()
  setupMenu()
  setupIpc()
  initMeetingPill({
    getState: (app) => ({
      app,
      templates: data.templates.map((t) => ({ id: t.id, title: t.title })),
      theme: data.settings.theme
    }),
    onAction: onPillAction
  })
  initIndicator({
    mainWindow: () => win,
    enabled: () => data.settings.liveIndicator,
    theme: () => data.settings.theme,
    openNote: (noteId) => withMainWindow((w) => w.webContents.send('indicator:open-note', noteId))
  })
  createWindow()
  started = true
  if (!features.cloudTranscription || data.settings.transcriptionProvider === 'whisper')
    asr.prewarmModel(data.settings.whisperModel)
  initDictation({ settings: () => data.settings, theme: () => data.settings.theme })
  setMeetingDetection(data.settings.detectMeetings, meetingHandlers)
  initSemantic((status) => {
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send('semantic:status', status)
  })
  startUpdateChecks()
  // Audio still waiting for recovery is deleted once it is older than the app allows.
  setInterval(() => recordings.expire().catch(() => {}), 3600_000).unref()
  // Audio capture doesn't survive sleep; the renderer stops transcription cleanly first.
  powerMonitor.on('suspend', () => win?.webContents.send('system:suspend'))
  nativeTheme.on('updated', syncWindowColors)
  // The meeting card and the indicator are windows too, so they don't count.
  app.on('activate', () => {
    if (!win || win.isDestroyed()) createWindow()
  })
})

// Until the database is open there is nothing to show; the window opens by itself once it is.
let started = false
const showMainWindow = () => {
  if (started) withMainWindow(() => {})
}
app.on('second-instance', showMainWindow)
app.on('open-url', (e) => {
  e.preventDefault()
  // A link that launched Oats is answered by the window opening on ready.
  if (app.isReady()) showMainWindow()
})

// Quitting waits for the silo to save what it was sent and close the database.
let quitting = false
app.on('before-quit', (e) => {
  if (quitting) return
  quitting = true
  e.preventDefault()
  recordings.closeAll()
  setMeetingDetection(false, meetingHandlers)
  asr.stopListener()
  closeSilo().finally(() => app.quit())
})
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
