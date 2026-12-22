// Data model: documents (title, notes, transcript, generated panels) and folder lists.

export type Speaker = 'me' | 'them'

export interface TranscriptSegment {
  id: string
  speaker: Speaker
  text: string
  start: number // ms since recording began
  end: number
  speakerId?: string // set by offline speaker separation for "them" segments
  /** Word timings (absolute ms), kept until speaker separation has split the line. */
  words?: TranscriptWord[]
}

export interface TranscriptWord {
  text: string
  start: number
  end: number
}

export interface NoteSpeaker {
  id: string
  name: string
  embedding: number[]
}

export type PermissionKind = 'microphone' | 'systemAudio'
export type PermissionState = 'granted' | 'denied' | 'not-determined' | 'unknown'
export type Permissions = Record<PermissionKind, PermissionState>

/** Whether the app opens when the user logs in, as the system's login items have it. */
export interface LoginItem {
  /** False in a dev run and where the system has no login items we can set. */
  available: boolean
  open: boolean
  /** macOS: added, but waiting to be allowed in System Settings → Login Items. */
  needsApproval: boolean
}

/** A call app detected using the microphone. */
export interface MeetingApp {
  bundleId: string
  name: string
  browser: boolean
}

/** An input device a call app records from, as Core Audio names it. */
export interface MicInput {
  uid: string
  name: string
  /** Selected data source on devices that have them (Chromium labels the device by it). */
  source?: string
}

/** Which microphone a session records "Me" from. */
export type MicSource = 'call' | 'system' | 'device'

/** What the floating "meeting detected" card shows. */
export interface PillState {
  app: MeetingApp
  templates: { id: string; title: string }[]
  theme: Theme
}

export type PillAction =
  | { type: 'take-notes'; templateId?: string }
  | { type: 'dismiss' }
  | { type: 'ignore-app' }

/**
 * What the live indicator (main/indicator.ts) shows, sent by the main window, which records.
 * Nothing is sent (null) when there is nothing to show.
 */
export interface IndicatorState {
  noteId: string
  /** "starting": capture is starting or the Whisper model loads; a spinner stands in for the level. */
  status: 'starting' | 'recording'
  /** The clock runs on from `elapsedMs` at `at`; otherwise it stands still. */
  running: boolean
  /** The note's recorded time at `at` (Date.now()). */
  elapsedMs: number
  at: number
  /** The end of the transcript (lines of the same speaker joined), shown on hover. */
  lines: { id: string; speaker: Speaker; text: string }[]
  /** What is being said right now, not final yet. */
  partials: Record<Speaker, string>
}

/** Where the capsule is in the indicator window: it stays put on screen while the window widens. */
export interface IndicatorLayout {
  expanded: boolean
  /** The capsule's top, from the window's top. */
  capsuleTop: number
}

/** What the indicator window gets: the state, or a made-up one for the settings preview. */
export interface IndicatorView extends IndicatorState {
  theme: Theme
  preview: boolean
}

/** Sent to the main window to start notes for a detected call. */
export interface MeetingStart {
  app: MeetingApp
  templateId?: string
}

/** One channel of a recording session kept on disk as a 16 kHz WAV. */
export interface RecordingMeta {
  id: string
  sessionId: string
  noteId: string
  channel: Speaker
  /** Note transcript time (ms) at which this recording starts. */
  offset: number
  startedAt: string
  endedCleanly?: boolean
}

/** A segment from offline re-transcription of a recording (ms relative to its start). */
export interface RecoveredSegment {
  text: string
  startMs: number
  endMs: number
  words?: { w: string; s: number; e: number }[]
}

export interface DiarizationResult {
  modelId: string
  durationMs: number
  segments: { speakerId: string; startMs: number; endMs: number }[]
  speakerEmbeddings: Record<string, number[]>
}

export interface Panel {
  id: string
  templateId: string
  title: string
  markdown: string // raw model output
  html: string // rendered + authorship-marked, editable by the user
  /** The user changed the generated text, so replacing it would lose their edits. */
  edited?: boolean
  createdAt: string
}

export interface Attendee {
  name: string
  email?: string
}

export interface Note {
  id: string
  title: string
  notesHtml: string
  notesMarkdown: string
  transcript: TranscriptSegment[]
  /** How much audio has been recorded into this note (ms); the next session's timeline continues from it. */
  recordedMs?: number
  speakers?: NoteSpeaker[]
  panels: Panel[]
  folderIds: string[]
  attendees: Attendee[]
  calendarEventId?: string
  /** The recurring series of that calendar event (`CalendarEvent.seriesId`), kept for folder rules. */
  seriesId?: string
  /** Folders the user won't have this note in: suggestions turned down, or taken out of by hand. */
  dismissedFolderSuggestions?: string[]
  /** What the model made of the meeting once its notes were written: kind, sensitivity, a folder. */
  classification?: NoteClassification
  /** Template picked when the note was started (e.g. from the meeting card). */
  templateId?: string
  createdAt: string
  updatedAt: string
  deletedAt?: string
}

export interface Folder {
  id: string
  name: string
  icon?: string
  createdAt: string
  /** Recurring meetings whose new notes are added to this folder by themselves. */
  seriesRules?: SeriesRule[]
  /** Series the user said no to adding here: the question isn't asked again. */
  declinedSeries?: string[]
}

/** The kinds of meeting the model tells apart (Granola's list). */
export const MEETING_TYPES = [
  'internal_team_sync',
  'one_on_one',
  'strategy_or_planning',
  'decision_or_problem_solving',
  'review_or_retro',
  'sales_or_prospect',
  'customer_success',
  'external_communications',
  'user_research',
  'recruiting',
  'people_or_hr',
  'governance_or_board',
  'learning_or_knowledge'
] as const
export type MeetingType = (typeof MEETING_TYPES)[number]

/** The model's answer about one meeting (docs/agent/folders.md, stage 3). */
export interface FolderVerdict {
  /** One of the folders it was shown, or null. */
  folderId: string | null
  /** A name for a new folder, when none fits and the meeting clearly belongs to something ongoing. */
  newFolder?: string
  meetingType?: MeetingType
  /** Pay, performance, health, dismissal, legal, M&A, investigations. */
  sensitive: boolean
  /** One short line, shown with the suggestion. */
  reason: string
}

export interface NoteClassification extends FolderVerdict {
  at: string
  /** What the user did with the folder in it; it is asked for once per note. */
  status: 'pending' | 'accepted' | 'dismissed'
}

/** What the model is shown to pick a folder: no names of people, only their mail domains. */
export interface FolderRequest {
  title: string
  date: string
  domains: string[]
  /** The written notes, or the start of the transcript when there are none. */
  summary: string
  folders: { id: string; name: string; recent: string[] }[]
}

/** "Put the next meetings of this series into the folder." */
export interface SeriesRule {
  seriesId: string
  /** The meeting's title when the rule was made, for the list of rules. */
  title: string
  /** Calendar event ids of meetings the user took out of the folder: the rule leaves them alone. */
  skip: string[]
  createdAt: string
}

export interface Template {
  id: string
  title: string
  description: string
  sections: { heading: string; instructions: string }[]
  /** Free-form guidance for the whole document, used with or instead of fixed sections. */
  instructions?: string
  builtIn?: boolean
}

export interface Recipe {
  id: string
  slug: string
  title: string
  /** The question in a note's chat, about that one meeting. */
  prompt: string
  /** The question in a chat over several meetings (a folder or all of them); without it, `prompt`. */
  acrossPrompt?: string
  builtIn?: boolean
}

export interface CalendarEvent {
  id: string
  title: string
  start: string
  end: string
  attendees: Attendee[]
  location?: string
  url?: string
  allDay?: boolean
  /** Colour of the calendar the event comes from (connected accounts only). */
  color?: string
  /** Shared by every occurrence of a recurring meeting (its iCalendar UID); absent for one-off events. */
  seriesId?: string
}

/** Events from every calendar source; a failing source is reported without hiding the others. */
export interface CalendarResult {
  events: CalendarEvent[]
  errors: string[]
}

export type AccountProvider = 'google' | 'yandex'

export interface AccountCalendar {
  id: string
  name: string
  color?: string
  primary?: boolean
  enabled: boolean
  /** The user switched it on or off; otherwise it follows the default (on). */
  chosen?: boolean
}

/** A signed-in Google or Yandex account. Its tokens stay in the main process. */
export interface Account {
  id: string
  provider: AccountProvider
  email: string
  name: string
  avatarUrl?: string
  calendars: AccountCalendar[]
  connectedAt: string
  /** Set when the account needs to be signed in again. */
  error?: string
  /** Yandex: CalDAV didn't take the OAuth token, so it needs a calendar app password. */
  needsAppPassword?: boolean
}

export type IntegrationProvider = 'notion'

/** A connected Notion workspace. Its tokens stay in the main process. */
export interface Integration {
  id: string
  provider: IntegrationProvider
  workspaceName: string
  /** An emoji or an image URL. */
  workspaceIcon?: string
  connectedAt: string
  /** The Notion database notes are saved to; unset until one is found or created. */
  target?: { title: string; url: string }
  /** Set when Notion needs to be connected again or the database was lost. */
  error?: string
}

/** A Notion page Oats can create its database in. */
export interface NotionParentPage {
  id: string
  title: string
  icon?: string
}

/** What "Save to Notion" sends: the note's text as it is on screen. */
export interface NotionSaveRequest {
  noteId: string
  title: string
  /** ISO date of the meeting. */
  date: string
  attendees: string[]
  folders: string[]
  markdown: string
}

/** The Notion page a note was saved to. */
export interface NotionPageRef {
  pageId: string
  url: string
  savedAt: string
}

export type Theme = 'system' | 'light' | 'dark'

export type TranscriptionProvider = 'deepgram' | 'whisper'

export interface WhisperModel {
  id: string
  label: string
  size: string
  status: 'missing' | 'downloading' | 'ready'
  stage?: 'download' | 'compile'
  progress?: number
  error?: string
}

/** Events from the local Whisper listener (channel 0 = mic, 1 = system audio). */
export type AsrEvent =
  | {
      type: 'partial' | 'final'
      channel: number
      text: string
      startMs: number
      endMs: number
      words?: { w: string; s: number; e: number }[]
    }
  | { type: 'error'; message: string }

/** A newer release: offered as a download, or (Windows) already downloaded and installed on restart. */
export type UpdateState =
  | { status: 'available'; version: string; downloadUrl: string }
  | { status: 'ready'; version: string }

/** API keys, or the user's own Claude Code / Codex CLI signed in with their subscription. */
export type AiProvider = 'anthropic' | 'openai' | 'claude-cli' | 'codex-cli'

export type CliStatus = { ok: true; detail: string } | { ok: false; message: string }

/** A model the Codex CLI offers in its own picker. */
export interface CliModel {
  id: string
  name: string
  description: string
}

export interface Settings {
  aiProvider: AiProvider
  anthropicApiKey: string
  openaiApiKey: string
  openaiModel: string
  /** Model for `codex exec`; empty uses the CLI's own default. */
  codexModel: string
  transcriptionProvider: TranscriptionProvider
  whisperModel: string
  deepgramApiKey: string
  model: string
  language: string
  /** Meetings in Russian ("ru"): GigaAM v3, or the Whisper model above. */
  russianEngine: RussianEngine
  icsUrl: string
  theme: Theme
  userName: string
  /**
   * "call": the microphone the call app uses (macOS 14.2+; the system default until
   * a call opens one), "system": the system default, "device": `micLabel`.
   */
  micSource: MicSource
  /** The chosen input device's label when `micSource` is "device". */
  micLabel: string
  captureSystemAudio: boolean
  separateSpeakers: boolean
  /** Keep a local copy of the audio until the session is processed, to recover from failures. */
  keepAudioBackup: boolean
  /** The first-run setup wizard was finished or skipped. */
  setupCompleted: boolean
  /** Offer to take notes when a meeting app starts using the microphone. */
  detectMeetings: boolean
  /** Bundle ids of apps the user chose never to be asked about. */
  ignoredMeetingApps: string[]
  /** Coming up lists events with nobody invited and no video link too (focus time, reminders). */
  showSoloEvents: boolean
  /** macOS: the next meeting and the time until it starts, in the menu bar. */
  menuBarMeeting: boolean
  /** A small capsule at the screen's right edge while a note is transcribed and the app isn't in front. */
  liveIndicator: boolean
  /** Hold a key, speak, and the text is typed where the cursor is (Apple Silicon). */
  dictation: boolean
  dictationKey: DictationKey
  /** "auto" tells Russian from English for each dictation. */
  dictationLanguage: 'auto' | 'ru' | 'en'
  dictationSounds: boolean
  /** How many days dictations stay in the history: 0 keeps none, null keeps them all. */
  dictationHistoryDays: number | null
  /** Names and terms spelled the user's way, whatever the model heard. */
  dictationDictionary: DictationTerm[]
  /** Say a phrase, and this text is typed instead. */
  dictationReplacements: DictationReplacement[]
  /** Capital letters and punctuation for each kind of app. */
  dictationStyles: Record<DictationAppKind, DictationStyle>
  /** A note in no folder suggests one from past notes: same series, same title, the same people. */
  suggestFolders: boolean
  /** Recurring meetings the user said no to a folder of their own for. */
  declinedSeriesFolders: string[]
  /** Words never sent to the model, in any form (apps whose requests go through the anonymizer). */
  hiddenWords: string[]
  /** Words that look like names but aren't: not hidden by guesswork and not asked about again. */
  allowedWords: string[]
}

/** A dictionary entry: the term, and how the model writes it when it gets it wrong. */
export type RussianEngine = 'gigaam' | 'whisper'

/** GigaAM, the Russian speech model meetings and dictation share, as Settings → Transcription shows it. */
export interface GigaAMStatus {
  /** This computer's audio helper can run it. */
  available: boolean
  state: 'missing' | 'downloading' | 'ready'
  progress?: number
  error?: string
}

export interface DictationTerm {
  term: string
  heardAs: string[]
}

export interface DictationReplacement {
  say: string
  text: string
}

/** The kinds of app a style is chosen for (SpeltCore AppCategory); everything else is typed as heard. */
export type DictationAppKind = 'email' | 'work' | 'personal' | 'ai'

/** Granola's four styles: they change capital letters and punctuation, never words (SpeltCore TextStyle). */
export type DictationStyle = 'formal' | 'casual' | 'very_casual' | 'excited'

/** One typed dictation, as kept in the history. */
export interface DictationEntry {
  id: string
  createdAt: string
  /** What was typed, after the dictionary, replacements and style. */
  text: string
  language?: string
  engine?: string
  /** How long the recording was. */
  audioMs?: number
  /** The app it went into. */
  app?: string
  appId?: string
}

/** The modifier held to dictate; same names as Spelt's (SpeltCore HoldKey). */
export type DictationKey = 'rightOption' | 'rightCommand' | 'fn'

/**
 * Dictation as the settings page shows it. "starting": the Whisper model is loading;
 * "loading": GigaAM and the language detector are; "missing": they need downloading.
 */
export interface DictationStatus {
  /** Apple Silicon with the native audio helper; nowhere else for now. */
  available: boolean
  state: 'off' | 'starting' | 'loading' | 'ready' | 'missing' | 'downloading' | 'error'
  progress?: number
  message?: string
  /** Accessibility is granted to the app: without it the key can't be watched or text typed. */
  accessibility: boolean
}

/** What the dictation pill shows; sent by main to its window. */
export type DictationPillView =
  | { mode: 'recording'; locked: boolean }
  | { mode: 'transcribing' }
  | { mode: 'message'; text: string }

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

/** Local semantic search: the embedding model and how far indexing has got. */
export interface SemanticStatus {
  /** "unavailable": no ONNX runtime for this platform (e.g. Intel Macs). */
  model: 'unavailable' | 'missing' | 'downloading' | 'ready'
  progress?: number
  error?: string
  /** Notes with up-to-date embeddings, out of all notes. */
  indexed: number
  total: number
}

/** A passage of a note that matches a query by meaning. */
export interface SemanticHit {
  noteId: string
  kind: 'notes' | 'panel' | 'transcript'
  /** Transcript passages only: where in the meeting it was said. */
  startMs?: number
  endMs?: number
  text: string
  score: number
}

/** A note without its transcript and generated panels, which are stored and sent apart. */
export type NoteRecord = Omit<Note, 'transcript' | 'panels'>

/** One message of a saved chat. */
export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
  createdAt: string
  /**
   * Answers only: how the answer ended. "cancelled" — the user stopped it, the text so far is kept;
   * "error" — no answer came. An answer cut off by quitting the app is never saved: that is a
   * question with no answer after it.
   */
  status?: 'completed' | 'cancelled' | 'error'
  /** What went wrong, with status "error". */
  error?: string
  /** The word that could not be hidden from the model, when that was it. */
  word?: string
  /** How many meetings were read out of how many were found ("Read 8 of 23 meetings"). */
  read?: { count: number; of: number }
  /** The model that answered, so an old chat shows which model said what. */
  model?: string
  /** The slug of the recipe the question was asked with, for the "/tldr" label above it. */
  recipe?: string
}

/** A saved conversation with the chat, started on the home page, in a note or in a folder. */
export interface Chat {
  id: string
  /** From the first question; the user can rename it. */
  title: string
  /** Where it was started and which notes it answers from. Never changes after it is created. */
  scope: ChatScope
  /** Set for scope "folder". */
  folderId?: string
  /** Set for scope "note". */
  noteId?: string
  messages: ChatTurn[]
  /** Note id → what the answers cite it by (m1, m2…), so old answers keep their links. */
  refs: Record<string, string>
  /**
   * The model picked in this chat. It applies only while `provider` is still the one chosen in
   * Settings › AI; otherwise, or when unset, the chat uses the model from the settings.
   */
  provider?: AiProvider
  model?: string
  createdAt: string
  updatedAt: string
}

/** A chat without its messages, which are stored and sent apart. */
export type ChatRecord = Omit<Chat, 'messages'>

/** One change the renderer saves; it sends these instead of the whole AppData. */
export type DataOp =
  | { type: 'note'; note: NoteRecord }
  | { type: 'note-delete'; id: string }
  | { type: 'transcript-append'; noteId: string; segments: TranscriptSegment[] }
  | { type: 'transcript-replace'; noteId: string; segments: TranscriptSegment[] }
  | { type: 'panels'; noteId: string; panels: Panel[] }
  | { type: 'folders'; folders: Folder[] }
  | { type: 'templates'; templates: Template[] }
  | { type: 'recipes'; recipes: Recipe[] }
  | { type: 'settings'; settings: Settings }
  | { type: 'chat'; chat: ChatRecord }
  /** Messages added at the end of a chat: every new question and answer. */
  | { type: 'chat-append'; chatId: string; turns: ChatTurn[] }
  /** All the messages of a chat, when an earlier one changed (Retry replaces the answer it retries). */
  | { type: 'chat-replace'; chatId: string; turns: ChatTurn[] }
  | { type: 'chat-delete'; id: string }

export interface AppData {
  notes: Note[]
  folders: Folder[]
  /** Newest activity first. */
  chats: Chat[]
  templates: Template[]
  recipes: Recipe[]
  settings: Settings
}

export type AiStreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; text: string }
  /** `word`: what could not be hidden, when that is why nothing was sent. */
  | { type: 'error'; message: string; word?: string }

/** What last went out to a model, exactly as it was sent: with labels in place of names. In memory only. */
export interface SentRequest {
  at: string
  to: AiProvider
  system: string
  messages: ChatMessage[]
}

export interface EnhanceRequest {
  title: string
  notesMarkdown: string
  transcript: string
  template: Template
  attendees: Attendee[]
  date: string
  /** Full days since the meeting, for an app that doesn't give the model dates. */
  daysAgo: number
  needsTitle: boolean
}

export type ChatScope = 'note' | 'folder' | 'all'

/** A meeting handed to the chat; `ref` is what the model cites it by (meeting://<ref>). */
export interface ChatMeeting {
  ref: string
  title: string
  date: string
  daysAgo: number
  attendees: string
  notesMarkdown: string
  transcript: string
  /** The transcript was too long and only the passages matching the question are included. */
  excerpt?: boolean
}

export interface ChatRequest {
  messages: ChatMessage[]
  context: ChatMeeting[]
  scope: ChatScope
  /** Set for scope "folder". */
  folderName?: string
  /** How many meetings the search went through (the context holds the most relevant ones). */
  searched: number
  today: string
}
