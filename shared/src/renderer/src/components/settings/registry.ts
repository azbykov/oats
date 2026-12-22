import type { Settings } from '../../../../common/types'
import { isMac } from '../../lib/platform'
import { localTranscription, product } from '../../lib/product'
import type { SettingsPage } from '../../lib/store'

// Every setting by id: its title, the page it lives on, other words people search it by, and
// whether this app, on this computer, with these settings, shows it. Rows take their title from
// here, ⌘K searches it, and a link can point at a row by its id — so a setting an app leaves out
// (Notion and Deepgram in Rye) is hidden in one place and can't be found or linked to either.

export interface SettingsContext {
  mac: boolean
  settings: Settings
}

interface Setting {
  title: string
  page: SettingsPage
  aliases?: string[]
  visible?: (c: SettingsContext) => boolean
}

interface Page {
  id: SettingsPage
  label: string
  aliases?: string[]
  visible?: () => boolean
}

export const PAGES: Page[] = [
  { id: 'preferences', label: 'Preferences', aliases: ['general', 'appearance'] },
  { id: 'calendar', label: 'Calendar', aliases: ['accounts', 'google', 'yandex', 'events'] },
  { id: 'transcription', label: 'Transcription', aliases: ['audio', 'speech', 'whisper', 'microphone'] },
  {
    id: 'dictation',
    label: 'Typing (Spelt)',
    aliases: ['dictation', 'voice typing', 'hold to talk', 'speak'],
    // Mac (SpeltCore in the Swift sidecar) and Windows (main/dictation-win.ts).
    visible: () => isMac || window.oats.platform === 'win32'
  },
  { id: 'ai', label: 'AI', aliases: ['model', 'provider', 'claude', 'openai'] },
  { id: 'privacy', label: 'Privacy', aliases: ['names', 'anonymize', 'hidden', 'labels'], visible: () => product.features.hidesNames },
  { id: 'integrations', label: 'Integrations', aliases: ['notion', 'connectors'], visible: () => product.features.notion },
  { id: 'setup', label: 'Setup', aliases: ['permissions', 'status', 'checklist'] }
]

const provider = (...ids: Settings['aiProvider'][]) => (c: SettingsContext) => ids.includes(c.settings.aiProvider)

const SETTINGS = {
  // Preferences
  'your-name': { title: 'Your name', page: 'preferences', aliases: ['profile', 'name'] },
  'open-at-login': {
    title: `Open ${product.name} when you log in`,
    page: 'preferences',
    aliases: ['login', 'startup', 'launch at login', 'autostart', 'start automatically']
  },
  theme: { title: 'Theme', page: 'preferences', aliases: ['appearance', 'dark mode', 'light mode'] },
  'detect-meetings': {
    title: 'Detect meetings',
    page: 'preferences',
    aliases: ['calls', 'zoom', 'meet', 'teams', 'meeting card', 'notifications']
  },
  'suggest-folders': {
    title: 'Suggest folders',
    page: 'preferences',
    aliases: ['folders', 'sort notes', 'organize', 'recurring meetings', 'series']
  },
  'live-indicator': {
    title: product.strings.liveIndicator,
    page: 'preferences',
    aliases: ['recording indicator', 'transcribing', 'floating', 'screen edge', 'nub', 'overlay']
  },

  // Calendar
  'menu-bar-meeting': {
    title: 'Show upcoming meetings in menu bar',
    page: 'calendar',
    aliases: ['menu bar', 'tray', 'status bar', 'next meeting', 'countdown'],
    visible: (c) => c.mac
  },
  'solo-events': {
    title: 'Show events with no participants',
    page: 'calendar',
    aliases: ['coming up', 'focus time', 'reminders', 'empty events', 'participants']
  },
  'visible-calendars': {
    title: 'Visible calendars',
    page: 'calendar',
    aliases: ['hide calendar', 'show calendar', 'choose calendars', 'calendar list']
  },
  accounts: { title: 'Accounts', page: 'calendar', aliases: ['google', 'yandex', 'sign in', 'connect calendar'] },
  'calendar-feed': { title: 'Calendar feed (ICS)', page: 'calendar', aliases: ['ical', 'ics', 'outlook', 'subscribe'] },

  // Transcription
  'speech-to-text': {
    title: 'Speech-to-text',
    page: 'transcription',
    aliases: ['deepgram', 'cloud', 'whisper'],
    visible: () => product.features.cloudTranscription
  },
  'whisper-model': {
    title: 'Whisper model',
    page: 'transcription',
    aliases: ['download model', 'large-v3', 'turbo'],
    visible: (c) => localTranscription(c.settings)
  },
  'deepgram-key': {
    title: 'Deepgram API key',
    page: 'transcription',
    visible: (c) => !localTranscription(c.settings)
  },
  language: { title: 'Language', page: 'transcription', aliases: ['russian', 'english', 'multilingual'] },
  'russian-engine': {
    title: 'Russian speech model',
    page: 'transcription',
    aliases: ['gigaam', 'russian', 'русский', 'speech model'],
    visible: (c) => localTranscription(c.settings) && c.settings.language === 'ru'
  },
  microphone: { title: 'Microphone', page: 'transcription', aliases: ['mic', 'input', 'headset', 'me'] },
  'system-audio': {
    title: 'Capture system audio',
    page: 'transcription',
    aliases: ['them', 'speakers', 'other side', 'core audio tap', 'loopback']
  },
  'separate-speakers': {
    title: 'Separate speakers',
    page: 'transcription',
    aliases: ['diarization', 'speaker 1', 'who said what']
  },
  'keep-audio': { title: 'Keep audio until processed', page: 'transcription', aliases: ['recording', 'backup', 'wav'] },
  permissions: {
    title: 'Permissions',
    page: 'transcription',
    aliases: ['microphone access', 'screen recording', 'privacy']
  },

  // Dictation
  dictation: { title: 'Typing', page: 'dictation', aliases: ['dictation', 'voice typing', 'hold to talk', 'speak to type'] },
  'dictation-key': { title: 'Key to hold', page: 'dictation', aliases: ['shortcut', 'option', 'fn', 'globe', 'hotkey'] },
  'dictation-language': { title: 'Dictation language', page: 'dictation', aliases: ['russian', 'english', 'gigaam'] },
  'dictation-sounds': { title: 'Sounds', page: 'dictation', aliases: ['beep', 'chime'] },
  'dictation-history': { title: 'History', page: 'dictation', aliases: ['dictation history', 'what i dictated', 'voice typing history'] },
  'dictation-keep': { title: 'Keep history', page: 'dictation', aliases: ['auto-delete', 'retention', 'clear history'] },
  'dictation-dictionary': { title: 'Dictionary', page: 'dictation', aliases: ['names', 'terms', 'spelling', 'vocabulary', 'words'] },
  'dictation-replacements': {
    title: 'Replacements',
    page: 'dictation',
    aliases: ['snippets', 'text expansion', 'phrases', 'email address', 'shortcuts']
  },
  'dictation-styles': { title: 'Styles', page: 'dictation', aliases: ['punctuation', 'capital letters', 'lowercase', 'casual', 'formal'] },

  // AI
  'ai-provider': { title: 'AI provider', page: 'ai', aliases: ['claude', 'openai', 'chatgpt', 'subscription'] },
  'anthropic-key': { title: 'Anthropic API key', page: 'ai', visible: provider('anthropic') },
  'claude-code': { title: 'Claude Code', page: 'ai', aliases: ['claude subscription'], visible: provider('claude-cli') },
  model: { title: 'Model', page: 'ai', aliases: ['opus', 'sonnet', 'haiku'], visible: provider('anthropic', 'claude-cli') },
  'openai-key': { title: 'OpenAI API key', page: 'ai', visible: provider('openai') },
  'openai-model': { title: 'OpenAI model', page: 'ai', aliases: ['gpt'], visible: provider('openai') },
  codex: { title: 'Codex', page: 'ai', aliases: ['chatgpt subscription'], visible: provider('codex-cli') },
  'codex-model': { title: 'Codex model', page: 'ai', visible: provider('codex-cli') },
  'semantic-search': {
    title: 'Semantic search',
    page: 'ai',
    aliases: ['search by meaning', 'embeddings', 'e5', 'index']
  },

  // Privacy
  'names-hidden': { title: 'Names are hidden from the model', page: 'privacy', aliases: ['anonymize', 'pseudonym', 'labels', 'personal data'] },
  'always-hide': { title: 'Always hide', page: 'privacy', aliases: ['names', 'words', 'dictionary', 'hide word'] },
  'not-names': { title: 'Not names', page: 'privacy', aliases: ['allowed words', 'exceptions'] },
  'last-sent': { title: 'What was sent', page: 'privacy', aliases: ['last request', 'prompt', 'log'] },

  // Integrations
  notion: { title: 'Notion', page: 'integrations', aliases: ['export', 'database'], visible: () => product.features.notion },

  // Setup
  'setup-status': { title: 'Status', page: 'setup', aliases: ['setup', 'checklist', 'what is missing'] }
} satisfies Record<string, Setting>

export type SettingId = keyof typeof SETTINGS

export function setting(id: SettingId): Setting {
  return SETTINGS[id]
}

export const pageLabel = (id: SettingsPage) => PAGES.find((p) => p.id === id)?.label ?? id

export const pageVisible = (id: SettingsPage) => PAGES.find((p) => p.id === id)?.visible?.() ?? true

export function settingVisible(id: SettingId, c: SettingsContext) {
  const s: Setting = SETTINGS[id]
  return pageVisible(s.page) && (s.visible?.(c) ?? true)
}

export const isSettingId = (id: string): id is SettingId => id in SETTINGS

/** What ⌘K finds for a query: matching pages first, then matching settings this app shows. */
export function searchSettings(query: string, settings: Settings) {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const c: SettingsContext = { mac: isMac, settings }
  const hit = (title: string, aliases: string[] = []) =>
    title.toLowerCase().includes(q) || aliases.some((a) => a.includes(q))
  const pages = PAGES.filter((p) => (p.visible?.() ?? true) && hit(p.label, p.aliases)).map((p) => ({
    page: p.id,
    setting: undefined as SettingId | undefined,
    title: `${p.label} settings`,
    subtitle: 'Settings'
  }))
  const rows = (Object.keys(SETTINGS) as SettingId[])
    .filter((id) => settingVisible(id, c) && hit(setting(id).title, setting(id).aliases))
    .map((id) => ({ page: setting(id).page, setting: id, title: setting(id).title, subtitle: `Settings › ${pageLabel(setting(id).page)}` }))
  return [...pages, ...rows]
}
