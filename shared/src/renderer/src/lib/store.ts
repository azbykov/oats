import { create } from 'zustand'
import type { SetupStep } from './setup'
import type {
  Account,
  AppData,
  CalendarEvent,
  Chat,
  ChatTurn,
  Folder,
  Integration,
  MeetingApp,
  Note,
  NoteClassification,
  Panel,
  Settings,
  Template,
  TranscriptSegment
} from '../../../common/types'
import { changes } from './persist'
import { product } from './product'
import { eventSeriesPart, ruleFolders, seriesOf, shouldOffer, withDeclined, withoutRule, withRule, withSkip } from './series'

export type Route =
  | { view: 'home' }
  | { view: 'note'; id: string }
  | { view: 'folder'; id: string }
  | { view: 'templates' }
  /** All chats; with a note or folder, only that one's (from "All (N)" under its chat). */
  | { view: 'chats'; noteId?: string; folderId?: string }
  /** One chat across the main area; without an id, a new chat across all notes, made by its first question. */
  | { view: 'chat'; id?: string }
  /**
   * `setting` scrolls to that row (an id from the settings registry) and marks it. `sub` is a page
   * inside the page, reached from one of its rows (Dictation → History), with a way back to it.
   */
  | { view: 'settings'; tab?: SettingsPage; setting?: string; sub?: string }

export type SettingsPage = 'preferences' | 'calendar' | 'transcription' | 'dictation' | 'ai' | 'privacy' | 'integrations' | 'setup'

export type RecordingStatus = 'idle' | 'starting' | 'recording' | 'paused' | 'error'

/** An answer on its way; it lives here, not in the chat panel, so it carries on when the panel closes. */
export interface ChatStream {
  /** The text so far. */
  content: string
  /** Set once the search is done (not in a note's chat, which reads only that note). */
  read?: { count: number; of: number }
  /** Words that look like names: the question waits for the user to decide on them, and has not been sent. */
  unsure?: { words: string[]; send: () => void }
  /** Stops the answer; what came so far is saved as a stopped answer. */
  stop: () => void
}

interface State {
  data: AppData | null
  route: Route
  /** The setup wizard's open step; null when it is closed. */
  setupStep: SetupStep | null
  history: Route[]
  events: CalendarEvent[]
  /** Calendar sources that failed on the last refresh. */
  eventsErrors: string[]
  /** Signed-in Google / Yandex accounts (tokens stay in the main process). */
  accounts: Account[]
  /** Connected Notion workspace (tokens stay in the main process). */
  integrations: Integration[]
  searchOpen: boolean
  /** Note view without the sidebar and with the header hidden until hovered. */
  focusMode: boolean
  recording: {
    noteId: string | null
    status: RecordingStatus
    error?: string
    systemAudio: boolean
    /** The input device "Me" is recorded from right now. */
    micLabel?: string
    /** Local Whisper is loading its model; audio is recorded and transcribed once it's ready. */
    loadingModel?: boolean
    /** Why transcription stopped by itself, shown until it is resumed. */
    autoStopped?: string
  }
  partials: Record<'me' | 'them', string>
  level: number
  /** Notes being generated; a count, since a stream outlives the note view that started it. */
  enhancing: number
  diarizing: Record<string, { status: 'running' | 'error'; message?: string }>
  /** Call apps currently using the microphone (meeting detection). */
  meetingApps: MeetingApp[]
  /** Answers being written, by chat id. */
  chatStreams: Record<string, ChatStream>
  /** A note of a recurring meeting just went into a folder: ask whether the next meetings go there too. */
  seriesOffer: SeriesOffer | null

  load: () => Promise<void>
  /** `replace` swaps the current page instead of stacking it (a new chat turning into the saved one). */
  navigate: (route: Route, opts?: { replace?: boolean }) => void
  openSetup: (step: SetupStep | null) => void
  back: () => void
  setSearchOpen: (open: boolean) => void
  setFocusMode: (on: boolean) => void
  setEvents: (events: CalendarEvent[], errors?: string[]) => void
  setAccounts: (accounts: Account[]) => void
  setIntegrations: (integrations: Integration[]) => void

  createNote: (init?: Partial<Note>) => Note
  createNoteFromEvent: (event: CalendarEvent) => Note
  updateNote: (id: string, patch: Partial<Note>) => void
  deleteNote: (id: string) => void
  appendTranscript: (id: string, seg: TranscriptSegment) => void
  renameSpeaker: (id: string, speakerId: string, name: string) => void
  /** Removes a transcript line as shown (consecutive segments merged by mergeTranscript). */
  deleteTranscriptLine: (id: string, line: TranscriptSegment) => void
  addPanel: (id: string, panel: Panel) => void
  updatePanel: (id: string, panelId: string, patch: Partial<Panel>) => void
  removePanel: (id: string, panelId: string) => void

  createFolder: (name: string) => Folder
  renameFolder: (id: string, name: string) => void
  deleteFolder: (id: string) => void
  toggleNoteFolder: (noteId: string, folderId: string) => void
  /** "Put the next meetings here?": yes makes the rule, no stops asking for this series and folder. */
  answerSeriesOffer: (yes: boolean) => void
  /** The model's answer about a note (lib/classify.ts); not an edit, so the note keeps its time. */
  setClassification: (noteId: string, c: NoteClassification) => void
  /** The model's folder: yes puts the note there (making the folder if it is a new one), no dismisses it. */
  answerClassification: (noteId: string, yes: boolean) => void
  /** The note won't be suggested this folder again. */
  dismissFolderSuggestion: (noteId: string, folderId: string) => void
  /** A folder for a recurring meeting: every note of the series goes in, and so will the next ones. */
  createSeriesFolder: (seriesId: string, name: string) => Folder
  /** No folder for this series, and no more offers of one. */
  declineSeriesFolder: (seriesId: string) => void
  removeSeriesRule: (folderId: string, seriesId: string) => void

  createChat: (init: Pick<Chat, 'title' | 'scope' | 'noteId' | 'folderId'>) => Chat
  /** Changes the chat itself (title, refs, model), not its messages. */
  updateChat: (id: string, patch: Partial<Omit<Chat, 'id' | 'messages'>>) => void
  /** Adds a message at the end; the chat moves to the top of the list. */
  addChatTurn: (id: string, turn: ChatTurn) => void
  /** Takes off the last message: Retry drops the answer it replaces. */
  dropLastChatTurn: (id: string) => void
  /** For good: there is no trash for chats. An answer still coming is stopped and dropped. */
  deleteChat: (id: string) => void
  setChatStream: (id: string, stream: ChatStream | null) => void
  patchChatStream: (id: string, patch: Partial<ChatStream>) => void

  saveTemplate: (t: Template) => void
  deleteTemplate: (id: string) => void
  updateSettings: (patch: Partial<Settings>) => void

  setRecording: (patch: Partial<State['recording']>) => void
  setPartial: (speaker: 'me' | 'them', text: string) => void
  setLevel: (level: number) => void
  trackEnhancing: (delta: 1 | -1) => void
  setDiarizing: (noteId: string, state: State['diarizing'][string] | null) => void
  setMeetingApps: (apps: MeetingApp[]) => void
}

export interface SeriesOffer {
  noteId: string
  folderId: string
  seriesId: string
}

export const uid = () => crypto.randomUUID()
const now = () => new Date().toISOString()

export const useStore = create<State>((set, get) => {
  const mutate = (fn: (d: AppData) => AppData) => {
    const d = get().data
    if (!d) return
    const next = fn(d)
    set({ data: next })
    const ops = changes(d, next)
    if (ops.length) window.oats.applyData(ops)
  }
  const mapNote = (id: string, fn: (n: Note) => Note) =>
    mutate((d) => ({ ...d, notes: d.notes.map((n) => (n.id === id ? fn(n) : n)) }))
  const mapChat = (id: string, fn: (c: Chat) => Chat) =>
    mutate((d) => ({ ...d, chats: d.chats.map((c) => (c.id === id ? fn(c) : c)) }))

  return {
    data: null,
    route: { view: 'home' },
    setupStep: null,
    history: [],
    events: [],
    eventsErrors: [],
    accounts: [],
    integrations: [],
    searchOpen: false,
    focusMode: false,
    recording: { noteId: null, status: 'idle', systemAudio: false },
    partials: { me: '', them: '' },
    level: 0,
    enhancing: 0,
    diarizing: {},
    meetingApps: [],
    chatStreams: {},
    seriesOffer: null,

    load: async () => {
      const [data, accounts, integrations] = await Promise.all([
        window.oats.loadData(),
        window.oats.listAccounts(),
        product.features.notion ? window.oats.listIntegrations() : []
      ])
      set({ data, accounts, integrations })
    },
    openSetup: (setupStep) => set({ setupStep }),
    // Moving between settings pages replaces the page instead of stacking it, so Back leaves settings in one step.
    navigate: (route, opts) =>
      set((s) =>
        opts?.replace || (s.route.view === 'settings' && route.view === 'settings')
          ? { route }
          : { route, history: [...s.history, s.route].slice(-50) }
      ),
    back: () =>
      set((s) => {
        const history = [...s.history]
        const route = history.pop() ?? { view: 'home' }
        return { route, history }
      }),
    setSearchOpen: (searchOpen) => set({ searchOpen }),
    setFocusMode: (focusMode) => set({ focusMode }),
    setEvents: (events, eventsErrors = []) => set({ events, eventsErrors }),
    setAccounts: (accounts) => set({ accounts }),
    setIntegrations: (integrations) => set({ integrations }),

    createNote: (init) => {
      const note: Note = {
        id: uid(),
        title: '',
        notesHtml: '',
        notesMarkdown: '',
        transcript: [],
        panels: [],
        folderIds: [],
        attendees: [],
        createdAt: now(),
        updatedAt: now(),
        ...init
      }
      mutate((d) => ({ ...d, notes: [note, ...d.notes] }))
      return note
    },
    createNoteFromEvent: (event) => {
      const existing = get().data?.notes.find((n) => n.calendarEventId === event.id && !n.deletedAt)
      if (existing) return existing
      return get().createNote({
        title: event.title,
        attendees: event.attendees,
        calendarEventId: event.id,
        ...(event.seriesId && { seriesId: event.seriesId }),
        folderIds: ruleFolders(get().data?.folders ?? [], event)
      })
    },
    updateNote: (id, patch) => mapNote(id, (n) => ({ ...n, ...patch, updatedAt: now() })),
    deleteNote: (id) =>
      mutate((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== id) })),
    // Segments stay as Deepgram finalised them so speaker separation can label each
    // one; the transcript view merges consecutive lines from the same speaker.
    appendTranscript: (id, seg) =>
      mapNote(id, (n) => ({ ...n, transcript: [...n.transcript, seg], updatedAt: now() })),
    renameSpeaker: (id, speakerId, name) =>
      mapNote(id, (n) => ({
        ...n,
        speakers: n.speakers?.map((s) => (s.id === speakerId ? { ...s, name } : s))
      })),
    deleteTranscriptLine: (id, line) =>
      mapNote(id, (n) => ({
        ...n,
        transcript: n.transcript.filter(
          (s) =>
            !(
              s.speaker === line.speaker &&
              s.speakerId === line.speakerId &&
              s.start >= line.start &&
              s.end <= line.end
            )
        ),
        updatedAt: now()
      })),
    addPanel: (id, panel) => mapNote(id, (n) => ({ ...n, panels: [...n.panels, panel], updatedAt: now() })),
    updatePanel: (id, panelId, patch) =>
      mapNote(id, (n) => ({
        ...n,
        panels: n.panels.map((p) => (p.id === panelId ? { ...p, ...patch } : p))
      })),
    removePanel: (id, panelId) =>
      mapNote(id, (n) => ({ ...n, panels: n.panels.filter((p) => p.id !== panelId) })),

    createFolder: (name) => {
      const folder: Folder = { id: uid(), name, createdAt: now() }
      mutate((d) => ({ ...d, folders: [...d.folders, folder] }))
      return folder
    },
    renameFolder: (id, name) =>
      mutate((d) => ({ ...d, folders: d.folders.map((f) => (f.id === id ? { ...f, name } : f)) })),
    deleteFolder: (id) => {
      // Its series rules go with it.
      mutate((d) => ({
        ...d,
        folders: d.folders.filter((f) => f.id !== id),
        notes: d.notes.map((n) => ({ ...n, folderIds: n.folderIds.filter((f) => f !== id) }))
      }))
      if (get().seriesOffer?.folderId === id) set({ seriesOffer: null })
    },
    toggleNoteFolder: (noteId, folderId) => {
      const d = get().data
      const note = d?.notes.find((n) => n.id === noteId)
      const folder = d?.folders.find((f) => f.id === folderId)
      if (!d || !note || !folder) return
      const adding = !note.folderIds.includes(folderId)
      const seriesId = seriesOf(note, d.notes, get().events)
      mutate((d) => ({
        ...d,
        notes: d.notes.map((n) =>
          n.id === noteId
            ? {
                ...n,
                // Kept on the note, so the series is known after the event leaves the calendar window.
                ...(seriesId && { seriesId }),
                folderIds: adding ? [...n.folderIds, folderId] : n.folderIds.filter((f) => f !== folderId),
                // Taken out by hand: not suggested back. Put in by hand: a past "no" to it no longer stands.
                dismissedFolderSuggestions: adding
                  ? n.dismissedFolderSuggestions?.filter((f) => f !== folderId)
                  : [...(n.dismissedFolderSuggestions ?? []).filter((f) => f !== folderId), folderId]
              }
            : n
        ),
        // Taken out by hand, the meeting stays out: the folder's rule for its series skips it.
        folders:
          seriesId && note.calendarEventId
            ? d.folders.map((f) => (f.id === folderId ? withSkip(f, seriesId, note.calendarEventId!, !adding) : f))
            : d.folders
      }))
      if (adding && seriesId && shouldOffer(folder, seriesId)) set({ seriesOffer: { noteId, folderId, seriesId } })
      else if (!adding && get().seriesOffer?.noteId === noteId && get().seriesOffer?.folderId === folderId) {
        set({ seriesOffer: null })
      }
    },
    answerSeriesOffer: (yes) => {
      const offer = get().seriesOffer
      if (!offer) return
      set({ seriesOffer: null })
      const note = get().data?.notes.find((n) => n.id === offer.noteId)
      mutate((d) => ({
        ...d,
        folders: d.folders.map((f) =>
          f.id !== offer.folderId
            ? f
            : yes
              ? withRule(f, offer.seriesId, note?.title.trim() || 'Untitled meeting', now())
              : withDeclined(f, offer.seriesId)
        )
      }))
    },
    setClassification: (noteId, classification) => mapNote(noteId, (n) => ({ ...n, classification })),
    answerClassification: (noteId, yes) => {
      const c = get().data?.notes.find((n) => n.id === noteId)?.classification
      if (!c || c.status !== 'pending') return
      const folderId = yes ? (c.folderId ?? (c.newFolder ? get().createFolder(c.newFolder).id : null)) : null
      if (folderId) get().toggleNoteFolder(noteId, folderId)
      else if (!yes && c.folderId) get().dismissFolderSuggestion(noteId, c.folderId)
      get().setClassification(noteId, { ...c, status: yes ? 'accepted' : 'dismissed' })
    },
    dismissFolderSuggestion: (noteId, folderId) =>
      mapNote(noteId, (n) =>
        n.dismissedFolderSuggestions?.includes(folderId)
          ? n
          : { ...n, dismissedFolderSuggestions: [...(n.dismissedFolderSuggestions ?? []), folderId] }
      ),
    createSeriesFolder: (seriesId, name) => {
      const folder = withRule({ id: uid(), name, createdAt: now() }, seriesId, name, now())
      const inSeries = (n: Note) =>
        !n.deletedAt && (n.seriesId === seriesId || (!!n.calendarEventId && eventSeriesPart(n.calendarEventId) === seriesId))
      mutate((d) => ({
        ...d,
        folders: [...d.folders, folder],
        notes: d.notes.map((n) =>
          inSeries(n) ? { ...n, seriesId, folderIds: [...n.folderIds, folder.id] } : n
        )
      }))
      return folder
    },
    declineSeriesFolder: (seriesId) => {
      const declined = get().data?.settings.declinedSeriesFolders ?? []
      if (!declined.includes(seriesId)) get().updateSettings({ declinedSeriesFolders: [...declined, seriesId] })
    },
    removeSeriesRule: (folderId, seriesId) =>
      mutate((d) => ({ ...d, folders: d.folders.map((f) => (f.id === folderId ? withoutRule(f, seriesId) : f)) })),

    createChat: (init) => {
      const chat: Chat = { id: uid(), messages: [], refs: {}, createdAt: now(), updatedAt: now(), ...init }
      mutate((d) => ({ ...d, chats: [chat, ...d.chats] }))
      return chat
    },
    updateChat: (id, patch) => mapChat(id, (c) => ({ ...c, ...patch })),
    addChatTurn: (id, turn) =>
      mutate((d) => {
        const chat = d.chats.find((c) => c.id === id)
        if (!chat) return d
        const next = { ...chat, messages: [...chat.messages, turn], updatedAt: now() }
        return { ...d, chats: [next, ...d.chats.filter((c) => c.id !== id)] }
      }),
    dropLastChatTurn: (id) => mapChat(id, (c) => ({ ...c, messages: c.messages.slice(0, -1) })),
    deleteChat: (id) => {
      // Stopping saves what came so far into the chat, so it goes before the chat does.
      get().chatStreams[id]?.stop()
      mutate((d) => ({ ...d, chats: d.chats.filter((c) => c.id !== id) }))
    },
    setChatStream: (id, stream) =>
      set((s) => {
        const chatStreams = { ...s.chatStreams }
        if (stream) chatStreams[id] = stream
        else delete chatStreams[id]
        return { chatStreams }
      }),
    patchChatStream: (id, patch) =>
      set((s) => (s.chatStreams[id] ? { chatStreams: { ...s.chatStreams, [id]: { ...s.chatStreams[id], ...patch } } } : {})),

    saveTemplate: (t) =>
      mutate((d) => ({
        ...d,
        templates: d.templates.some((x) => x.id === t.id)
          ? d.templates.map((x) => (x.id === t.id ? t : x))
          : [...d.templates, t]
      })),
    deleteTemplate: (id) => mutate((d) => ({ ...d, templates: d.templates.filter((t) => t.id !== id) })),
    updateSettings: (patch) => mutate((d) => ({ ...d, settings: { ...d.settings, ...patch } })),

    setRecording: (patch) => set((s) => ({ recording: { ...s.recording, ...patch } })),
    setPartial: (speaker, text) => set((s) => ({ partials: { ...s.partials, [speaker]: text } })),
    setLevel: (level) => set({ level }),
    trackEnhancing: (delta) => set((s) => ({ enhancing: s.enhancing + delta })),
    setMeetingApps: (meetingApps) => set({ meetingApps }),
    setDiarizing: (noteId, state) =>
      set((s) => {
        const diarizing = { ...s.diarizing }
        if (state) diarizing[noteId] = state
        else delete diarizing[noteId]
        return { diarizing }
      })
  }
})

export const useNote = (id: string) => useStore((s) => s.data?.notes.find((n) => n.id === id))
