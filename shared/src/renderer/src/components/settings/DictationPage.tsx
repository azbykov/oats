import { ArrowLeftRight, BookText, Clock, History, Keyboard, Languages, Mic, Type, Volume2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { DictationKey, DictationStatus, Settings } from '../../../../common/types'
import { isMac, thisComputer } from '../../lib/platform'
import { useStore } from '../../lib/store'
import { Button } from '../ui'
import { HistoryPage } from './dictation/HistoryPage'
import { openSub, shortDate, useDictationHistory } from './dictation/shared'
import { StylesPage } from './dictation/StylesPage'
import { DictionaryPage, ReplacementsPage } from './dictation/WordLists'
import { Card, GroupTitle, NavRow, Row, Select, SettingsPage, Switch } from './kit'
import { DictationDemo } from './DictationDemo'

// Dictation: hold a key, speak, and the text is typed where the cursor is, in any app.
// Main runs it (main/dictation.ts); this page turns it on and shows what it still needs.

// Windows has no Fn to listen to; the same settings stand for the keys in the same place.
const KEYS: { id: DictationKey; label: string }[] = isMac
  ? [
      { id: 'rightOption', label: 'Right ⌥ Option' },
      { id: 'rightCommand', label: 'Right ⌘ Command' },
      { id: 'fn', label: 'Fn / 🌐' }
    ]
  : [
      { id: 'rightOption', label: 'Right Alt' },
      { id: 'rightCommand', label: 'Right Ctrl' }
    ]

const LANGUAGES: { id: Settings['dictationLanguage']; label: string }[] = [
  { id: 'auto', label: 'Russian or English' },
  { id: 'ru', label: 'Русский' },
  { id: 'en', label: 'English' }
]

const KEY_NAMES: Record<DictationKey, string> = isMac
  ? { rightOption: 'right ⌥', rightCommand: 'right ⌘', fn: 'Fn' }
  : { rightOption: 'right Alt', rightCommand: 'right Ctrl', fn: 'right Alt' }

function useDictationStatus() {
  const [status, setStatus] = useState<DictationStatus | null>(null)
  useEffect(() => {
    window.oats.getDictationStatus().then(setStatus)
    const off = window.oats.onDictationStatus(setStatus)
    // Back from System Settings, where Accessibility may have been allowed.
    const refresh = () => window.oats.getDictationStatus().then(setStatus)
    window.addEventListener('focus', refresh)
    return () => {
      off()
      window.removeEventListener('focus', refresh)
    }
  }, [])
  return status
}

const KEEP: { id: string; label: string }[] = [
  { id: 'forever', label: 'Forever' },
  { id: '30', label: '30 days' },
  { id: '7', label: '7 days' },
  { id: '1', label: '1 day' },
  { id: '0', label: 'Don’t keep' }
]

export function DictationPage() {
  const route = useStore((s) => s.route)
  const sub = route.view === 'settings' ? route.sub : undefined
  if (sub === 'history') return <HistoryPage />
  if (sub === 'dictionary') return <DictionaryPage />
  if (sub === 'replacements') return <ReplacementsPage />
  if (sub === 'styles') return <StylesPage />
  return <MainPage />
}

function MainPage() {
  const settings = useStore((s) => s.data!.settings)
  const update = useStore((s) => s.updateSettings)
  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => update({ [k]: v } as Partial<Settings>)
  const status = useDictationStatus()
  const latest = useDictationHistory(2)
  const key = KEY_NAMES[settings.dictationKey]
  const keep = settings.dictationHistoryDays === null ? 'forever' : String(settings.dictationHistoryDays)
  const styled = Object.values(settings.dictationStyles).filter((s) => s !== 'formal').length

  return (
    <SettingsPage
      title="Typing"
      description={`Hold ${key}, speak, and let go: the text is typed where the cursor is, in any app. Tap it twice to keep talking hands-free, tap once more to stop. Esc cancels. Speech is recognised on ${thisComputer} and never leaves it.`}
    >
      <Card>
        <DictationDemo dictationKey={settings.dictationKey} language={settings.dictationLanguage} />
      </Card>

      <Card>
        <Row
          setting="dictation"
          icon={<Mic size={16} />}
          description={
            status && settings.dictation ? <StatusLine status={status} enabled /> : status?.available === false ? (
              <StatusLine status={status} enabled={false} />
            ) : (
              'Talk instead of type, in any app.'
            )
          }
          below={status && settings.dictation && hasActions(status) ? <div className="flex gap-2"><Actions status={status} /></div> : undefined}
        >
          <Switch
            label="Typing"
            checked={settings.dictation}
            disabled={status?.available === false}
            onChange={set('dictation')}
          />
        </Row>
        <Row setting="dictation-key" icon={<Keyboard size={16} />} description="Hold it to talk. Pressed with another key, it works as usual.">
          <Select
            value={!isMac && settings.dictationKey === 'fn' ? 'rightOption' : settings.dictationKey}
            options={KEYS}
            onChange={set('dictationKey')}
            className="w-44"
          />
        </Row>
      </Card>

      <GroupTitle>History</GroupTitle>
      <Card>
        <NavRow
          setting="dictation-history"
          icon={<History size={16} />}
          description="Everything you dictated, as it was typed"
          onClick={() => openSub('history')}
        />
        {latest?.map((e) => (
          <button
            key={e.id}
            type="button"
            onClick={() => openSub('history')}
            className="group/row relative flex w-full cursor-default gap-4 bg-fill-soft/40 px-4 py-3 text-left hover:bg-fill-soft"
          >
            <div className="settings-divider pointer-events-none absolute inset-x-4 top-0" />
            <span className="w-[86px] shrink-0 pl-0.5 text-xs leading-5 text-ink-tertiary tabular-nums">{shortDate(e.createdAt)}</span>
            <span className="line-clamp-2 min-w-0 flex-1 text-[13px] leading-5 text-ink-primary">{e.text}</span>
          </button>
        ))}
      </Card>

      <GroupTitle>Personalization</GroupTitle>
      <Card>
        <NavRow
          setting="dictation-dictionary"
          icon={<BookText size={16} />}
          description="Teach Oats the names and terms you use so they’re spelled right"
          value={settings.dictationDictionary.length || undefined}
          onClick={() => openSub('dictionary')}
        />
        <NavRow
          setting="dictation-replacements"
          icon={<ArrowLeftRight size={16} />}
          description="Say a phrase to type saved text, like your email address"
          value={settings.dictationReplacements.length || undefined}
          onClick={() => openSub('replacements')}
        />
        <NavRow
          setting="dictation-styles"
          icon={<Type size={16} />}
          description="Choose a writing style for each kind of app"
          value={styled ? `${styled} of 4` : undefined}
          onClick={() => openSub('styles')}
        />
      </Card>

      <GroupTitle>Options</GroupTitle>
      <Card>
        <Row
          setting="dictation-language"
          icon={<Languages size={16} />}
          description="Russian goes to GigaAM, English to the Whisper model chosen for meetings. With both, each dictation is told apart by a small Whisper model."
        >
          <Select value={settings.dictationLanguage} options={LANGUAGES} onChange={set('dictationLanguage')} className="w-44" />
        </Row>
        <Row setting="dictation-sounds" icon={<Volume2 size={16} />} description="A short sound when recording starts and stops.">
          <Switch label="Sounds" checked={settings.dictationSounds} onChange={set('dictationSounds')} />
        </Row>
        <Row setting="dictation-keep" icon={<Clock size={16} />} description="How long dictations stay in the history.">
          <Select
            value={keep}
            options={KEEP}
            onChange={(v) => {
              if (v === '0' && !confirm('Stop keeping dictations? The history is cleared now.')) return
              set('dictationHistoryDays')(v === 'forever' ? null : Number(v))
            }}
            className="w-44"
          />
        </Row>
      </Card>
    </SettingsPage>
  )
}

function StatusLine({ status, enabled }: { status: DictationStatus; enabled: boolean }) {
  if (!status.available) return <>{isMac ? 'Needs a Mac with Apple Silicon.' : 'Not available in this build of Oats.'}</>
  if (!enabled) return <>Off.</>
  switch (status.state) {
    case 'starting':
      return <>Loading the Whisper model…</>
    case 'loading':
      return <>Loading GigaAM and the language detector…</>
    case 'missing':
      return <>Needs GigaAM (Russian, 225 MB) and a small Whisper model (145 MB).</>
    case 'downloading':
      return <>Downloading… {Math.round((status.progress ?? 0) * 100)}%</>
    case 'error':
      return <>Not working: {status.message}</>
    case 'ready':
      return status.accessibility ? (
        <>Ready.</>
      ) : (
        <>Needs Accessibility, to see the key and type the text.</>
      )
    default:
      return null
  }
}

const hasActions = (status: DictationStatus) =>
  status.state === 'missing' || (status.state === 'error' && /download/i.test(status.message ?? '')) || !status.accessibility

function Actions({ status }: { status: DictationStatus }) {
  const buttons = []
  if (status.state === 'missing' || (status.state === 'error' && /download/i.test(status.message ?? '')))
    buttons.push(
      <Button key="download" variant="outline" size="sm" onClick={() => window.oats.downloadDictationModels()}>
        Download models
      </Button>
    )
  if (!status.accessibility)
    buttons.push(
      <Button key="ax" variant="outline" size="sm" onClick={() => window.oats.allowDictationAccessibility()}>
        Allow Accessibility
      </Button>
    )
  return buttons.length ? <>{buttons}</> : null
}
