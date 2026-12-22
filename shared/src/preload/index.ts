import { contextBridge, ipcRenderer } from 'electron'
import type {
  Account,
  AccountProvider,
  AiStreamEvent,
  AppData,
  AsrEvent,
  CalendarResult,
  ChatRequest,
  CliModel,
  CliStatus,
  DataOp,
  DiarizationResult,
  DictationEntry,
  DictationPillView,
  DictationStatus,
  EnhanceRequest,
  FolderRequest,
  FolderVerdict,
  GigaAMStatus,
  IndicatorLayout,
  IndicatorState,
  IndicatorView,
  Integration,
  IntegrationProvider,
  LoginItem,
  MeetingApp,
  MeetingStart,
  MicInput,
  NotionPageRef,
  NotionParentPage,
  NotionSaveRequest,
  PermissionKind,
  Permissions,
  PermissionState,
  PillAction,
  PillState,
  RecordingMeta,
  RecoveredSegment,
  SemanticHit,
  SemanticStatus,
  SentRequest,
  Theme,
  UpdateState,
  WhisperModel
} from '../common/types'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const on = <A extends any[]>(channel: string, cb: (...args: A) => void) => {
  const listener = (_e: Electron.IpcRendererEvent, ...args: unknown[]) => cb(...(args as A))
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.off(channel, listener)
  }
}

const api = {
  platform: process.platform,
  loadData: (): Promise<AppData> => ipcRenderer.invoke('data:load'),
  /** Saves changes; see DataOp. */
  applyData: (ops: DataOp[]) => ipcRenderer.send('data:apply', ops),
  /** Ids of notes containing every word of the query (words under 3 characters are ignored). */
  searchNotes: (query: string): Promise<string[]> => ipcRenderer.invoke('data:search', query),
  /** Ids of chats with a message containing every word of the query, latest first. */
  searchChats: (query: string): Promise<string[]> => ipcRenderer.invoke('data:search-chats', query),
  getSemanticStatus: (): Promise<SemanticStatus> => ipcRenderer.invoke('semantic:status'),
  onSemanticStatus: (cb: (status: SemanticStatus) => void) => on('semantic:status', cb),
  downloadSemanticModel: () => ipcRenderer.send('semantic:download'),
  removeSemanticModel: () => ipcRenderer.send('semantic:remove'),
  /** Passages closest in meaning to the query, or null when the model isn't downloaded. */
  semanticSearch: (query: string, noteIds?: string[], limit?: number): Promise<SemanticHit[] | null> =>
    ipcRenderer.invoke('semantic:search', query, noteIds, limit),
  enhance: (id: string, req: EnhanceRequest) => ipcRenderer.invoke('ai:enhance', id, req),
  chat: (id: string, req: ChatRequest) => ipcRenderer.invoke('ai:chat', id, req),
  abortAi: (id: string) => ipcRenderer.send('ai:abort', id),
  // Only in an app that hides names (Product.features.hidesNames).
  /** Words of a text that look like names and would be sent as they are. */
  unsureNames: (text: string): Promise<string[]> => ipcRenderer.invoke('names:unsure', text),
  /** Every form each word is hidden in. */
  hiddenForms: (words: string[]): Promise<string[][]> => ipcRenderer.invoke('names:forms', words),
  /** The last request to a model as it was sent, or null. */
  lastSent: (): Promise<SentRequest | null> => ipcRenderer.invoke('names:last-sent'),
  /** The model's folder for a meeting; null when this app doesn't ask it. */
  classifyNote: (req: FolderRequest): Promise<FolderVerdict | null> => ipcRenderer.invoke('ai:classify', req),
  listOpenAIModels: (): Promise<string[]> => ipcRenderer.invoke('ai:openai-models'),
  cliStatus: (kind: 'claude' | 'codex'): Promise<CliStatus> => ipcRenderer.invoke('ai:cli-status', kind),
  listCodexModels: (): Promise<CliModel[]> => ipcRenderer.invoke('ai:codex-models'),
  onAiEvent: (cb: (id: string, event: AiStreamEvent) => void) => on('ai:event', cb),
  listWhisperModels: (): Promise<WhisperModel[]> => ipcRenderer.invoke('asr:models'),
  downloadWhisperModel: (id: string) => ipcRenderer.send('asr:prepare', id),
  onWhisperModels: (cb: (models: WhisperModel[]) => void) => on('asr:models', cb),
  gigaamStatus: (): Promise<GigaAMStatus> => ipcRenderer.invoke('asr:gigaam'),
  downloadGigaAM: () => ipcRenderer.send('asr:prepare-gigaam'),
  onGigaAMStatus: (cb: (status: GigaAMStatus) => void) => on('asr:gigaam', cb),
  startWhisper: (model: string, language: string, words: boolean): Promise<void> =>
    ipcRenderer.invoke('asr:start', model, language, words),
  whisperLoaded: (model: string, language: string, words: boolean): Promise<boolean> =>
    ipcRenderer.invoke('asr:loaded', model, language, words),
  sendWhisperFrame: (kind: 1 | 2 | 3, channel: number, pcm?: ArrayBuffer) =>
    ipcRenderer.send('asr:frame', kind, channel, pcm),
  onWhisperEvent: (cb: (event: AsrEvent) => void) => on('asr:event', cb),
  nativeAudioAvailable: (): Promise<boolean> => ipcRenderer.invoke('native:available'),
  // Dictation (main/dictation.ts): its state for settings, and the pill window's view.
  getDictationStatus: (): Promise<DictationStatus> => ipcRenderer.invoke('dictation:status'),
  onDictationStatus: (cb: (status: DictationStatus) => void) => on('dictation:status', cb),
  downloadDictationModels: () => ipcRenderer.send('dictation:download'),
  allowDictationAccessibility: () => ipcRenderer.send('dictation:accessibility'),
  getDictationHistory: (limit?: number): Promise<DictationEntry[]> => ipcRenderer.invoke('dictation:history', limit),
  deleteDictations: (ids?: string[]): Promise<void> => ipcRenderer.invoke('dictation:history-delete', ids),
  onDictationHistoryChanged: (cb: () => void) => on('dictation:history-changed', cb),
  getDictationPill: (): Promise<(DictationPillView & { theme: Theme }) | null> => ipcRenderer.invoke('dictation-pill:get'),
  onDictationPill: (cb: (view: DictationPillView & { theme: Theme }) => void) => on('dictation-pill:view', cb),
  onDictationLevel: (cb: (level: number) => void) => on('dictation-pill:level', cb),
  // Windows: the hidden window that records dictations (main/dictation-win.ts).
  onDictationMicCommand: (cb: (command: { type: 'start' | 'stop' | 'play'; sound?: 'start' | 'stop' }) => void) =>
    on('dictation-mic:command', cb),
  dictationMicEvent: (event: { type: 'ready' | 'started' | 'stopped' | 'error'; message?: string }) =>
    ipcRenderer.send('dictation-mic:event', event),
  dictationMicChunk: (samples: Float32Array) => ipcRenderer.send('dictation-mic:chunk', samples),
  beginRecording: (meta: RecordingMeta) => ipcRenderer.send('rec:begin', meta),
  appendRecording: (id: string, pcm: ArrayBuffer) => ipcRenderer.send('rec:chunk', id, pcm),
  finishRecording: (id: string): Promise<void> => ipcRenderer.invoke('rec:finish', id),
  diarizeRecording: (id: string, maxSpeakers?: number): Promise<DiarizationResult> =>
    ipcRenderer.invoke('rec:diarize', id, maxSpeakers),
  transcribeRecording: (id: string, words: boolean): Promise<RecoveredSegment[]> =>
    ipcRenderer.invoke('rec:transcribe', id, words),
  removeRecording: (id: string): Promise<void> => ipcRenderer.invoke('rec:remove', id),
  leftoverRecordings: (): Promise<RecordingMeta[]> => ipcRenderer.invoke('rec:leftovers'),
  activeMeetingApps: (): Promise<MeetingApp[]> => ipcRenderer.invoke('meeting:active'),
  followCallMic: (on: boolean) => ipcRenderer.send('mic:follow', on),
  callMicInputs: (): Promise<MicInput[]> => ipcRenderer.invoke('mic:call-inputs'),
  onCallMicInputs: (cb: (inputs: MicInput[]) => void) => on('mic:call-inputs', cb),
  onMeetingDetected: (cb: (app: MeetingApp) => void) => on('meeting:detected', cb),
  onMeetingEnded: (cb: (app: MeetingApp) => void) => on('meeting:ended', cb),
  onSystemSuspend: (cb: () => void) => on('system:suspend', cb),
  onMeetingStart: (cb: (start: MeetingStart) => void) => on('meeting:start', cb),
  onMeetingIgnore: (cb: (app: MeetingApp) => void) => on('meeting:ignore', cb),
  previewMeetingCard: () => ipcRenderer.send('meeting:preview'),
  getPillState: (): Promise<PillState | null> => ipcRenderer.invoke('pill:get'),
  onPillState: (cb: (state: PillState) => void) => on('pill:state', cb),
  sendPillAction: (action: PillAction) => ipcRenderer.send('pill:action', action),
  /** Floating windows: whether clicks go through this window to the apps below. */
  setIgnoreMouse: (ignore: boolean) => ipcRenderer.send('window:ignore-mouse', ignore),
  // The live indicator. The main window sends what it shows and is brought forward on a click.
  setIndicatorState: (state: IndicatorState | null) => ipcRenderer.send('indicator:state', state),
  sendIndicatorLevel: (level: number) => ipcRenderer.send('indicator:level', level),
  onIndicatorOpenNote: (cb: (noteId: string) => void) => on('indicator:open-note', cb),
  previewLiveIndicator: () => ipcRenderer.send('indicator:preview'),
  // …and the indicator window itself.
  getIndicatorView: (): Promise<IndicatorView | null> => ipcRenderer.invoke('indicator:get'),
  onIndicatorView: (cb: (view: IndicatorView) => void) => on('indicator:view', cb),
  onIndicatorLevel: (cb: (level: number) => void) => on('indicator:level', cb),
  openIndicatorNote: () => ipcRenderer.send('indicator:open'),
  dragIndicator: (phase: 'start' | 'move' | 'end') => ipcRenderer.send('indicator:drag', phase),
  /** Hover: the window widens to the left for the transcript, or narrows back to the capsule. */
  expandIndicator: (open: boolean) => ipcRenderer.send('indicator:expand', open),
  onIndicatorLayout: (cb: (layout: IndicatorLayout) => void) => on('indicator:layout', cb),
  getCalendarEvents: (): Promise<CalendarResult> => ipcRenderer.invoke('calendar:events'),
  listAccounts: (): Promise<Account[]> => ipcRenderer.invoke('accounts:list'),
  accountProviders: (): Promise<Record<AccountProvider, boolean>> => ipcRenderer.invoke('accounts:providers'),
  connectAccount: (provider: AccountProvider): Promise<Account> => ipcRenderer.invoke('accounts:connect', provider),
  cancelConnect: () => ipcRenderer.send('accounts:cancel'),
  disconnectAccount: (id: string): Promise<void> => ipcRenderer.invoke('accounts:disconnect', id),
  setCalendarEnabled: (id: string, calendarId: string, enabled: boolean): Promise<void> =>
    ipcRenderer.invoke('accounts:set-calendar', id, calendarId, enabled),
  setAppPassword: (id: string, password: string): Promise<void> => ipcRenderer.invoke('accounts:app-password', id, password),
  /** Every calendar shown again, as when the account was connected. */
  resetCalendars: (): Promise<void> => ipcRenderer.invoke('accounts:reset-calendars'),
  /** The text of the menu bar item (macOS); null removes it. */
  setMenuBarMeeting: (text: string | null) => ipcRenderer.send('menubar:meeting', text),
  onAccountsChanged: (cb: (accounts: Account[]) => void) => on('accounts:changed', cb),
  listIntegrations: (): Promise<Integration[]> => ipcRenderer.invoke('integrations:list'),
  integrationProviders: (): Promise<Record<IntegrationProvider, boolean>> => ipcRenderer.invoke('integrations:providers'),
  /** Cancelled with cancelConnect, like an account sign-in. */
  connectNotion: (): Promise<Integration> => ipcRenderer.invoke('notion:connect'),
  disconnectIntegration: (id: string): Promise<void> => ipcRenderer.invoke('integrations:disconnect', id),
  onIntegrationsChanged: (cb: (integrations: Integration[]) => void) => on('integrations:changed', cb),
  /** Pages shared with Oats where it can create its database. */
  notionParents: (): Promise<NotionParentPage[]> => ipcRenderer.invoke('notion:parents'),
  setNotionParent: (pageId: string): Promise<void> => ipcRenderer.invoke('notion:set-parent', pageId),
  saveToNotion: (req: NotionSaveRequest): Promise<NotionPageRef> => ipcRenderer.invoke('notion:save', req),
  /** The Notion page the note was saved to, if any. */
  notionPage: (noteId: string): Promise<NotionPageRef | null> => ipcRenderer.invoke('notion:page', noteId),
  getLoginItem: (): Promise<LoginItem> => ipcRenderer.invoke('login-item:get'),
  setLoginItem: (open: boolean): Promise<LoginItem> => ipcRenderer.invoke('login-item:set', open),
  openLoginItemSettings: () => ipcRenderer.send('login-item:open-settings'),
  getSystemAudioMode: (): Promise<'tap' | 'screen' | 'loopback'> => ipcRenderer.invoke('media:system-audio-mode'),
  getPermissions: (): Promise<Permissions> => ipcRenderer.invoke('permissions:status'),
  requestPermission: (kind: PermissionKind): Promise<PermissionState> => ipcRenderer.invoke('permissions:request', kind),
  openPermissionSettings: (kind: PermissionKind) => ipcRenderer.send('permissions:open', kind),
  exportMarkdown: (name: string, markdown: string): Promise<boolean> =>
    ipcRenderer.invoke('export:markdown', name, markdown),
  openExternal: (url: string) => ipcRenderer.send('open-external', url),
  /** The page may not read the clipboard itself; plain-text paste goes through here. */
  readClipboardText: (): Promise<string> => ipcRenderer.invoke('clipboard:read-text'),
  getUpdate: (): Promise<UpdateState | null> => ipcRenderer.invoke('update:get'),
  onUpdate: (cb: (state: UpdateState) => void) => on('update:state', cb),
  installUpdate: () => ipcRenderer.send('update:install'),
  onMenu: (name: 'new-note' | 'search' | 'settings' | 'focus' | 'home', cb: () => void) => on(`menu:${name}`, cb)
}

export type OatsApi = typeof api

contextBridge.exposeInMainWorld('oats', api)
