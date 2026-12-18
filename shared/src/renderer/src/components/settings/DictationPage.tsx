import { Keyboard, Languages, Mic, Volume2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { DictationKey, DictationStatus, Settings } from '../../../../common/types'
import { useStore } from '../../lib/store'
import { Button } from '../ui'
import { Card, GroupTitle, Row, Select, SettingsPage, Switch } from './kit'
import { DictationDemo } from './DictationDemo'

// Dictation: hold a key, speak, and the text is typed where the cursor is, in any app.
// Main runs it (main/dictation.ts); this page turns it on and shows what it still needs.

const KEYS: { id: DictationKey; label: string }[] = [
  { id: 'rightOption', label: 'Right ⌥ Option' },
  { id: 'rightCommand', label: 'Right ⌘ Command' },
  { id: 'fn', label: 'Fn / 🌐' }
]

const LANGUAGES: { id: Settings['dictationLanguage']; label: string }[] = [
  { id: 'auto', label: 'Russian or English' },
  { id: 'ru', label: 'Русский' },
  { id: 'en', label: 'English' }
]

const KEY_NAMES: Record<DictationKey, string> = { rightOption: 'right ⌥', rightCommand: 'right ⌘', fn: 'Fn' }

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

export function DictationPage() {
  const settings = useStore((s) => s.data!.settings)
  const update = useStore((s) => s.updateSettings)
  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => update({ [k]: v } as Partial<Settings>)
  const status = useDictationStatus()
  const key = KEY_NAMES[settings.dictationKey]

  return (
    <SettingsPage
      title="Dictation"
      description={`Hold ${key}, speak, and let go: the text is typed where the cursor is, in any app. Tap it twice to keep talking hands-free, tap once more to stop. Esc cancels. Speech is recognised on this Mac and never leaves it.`}
    >
      <Card>
        <DictationDemo dictationKey={settings.dictationKey} language={settings.dictationLanguage} />
      </Card>

      <Card>
        <Row
          setting="dictation"
          icon={<Mic size={16} />}
          description={status ? <StatusLine status={status} enabled={settings.dictation} /> : undefined}
          below={
            <div className="flex gap-2">
              {status && settings.dictation && <Actions status={status} />}
              <Button variant="outline" size="sm" onClick={() => window.oats.previewDictationPill()}>
                Preview
              </Button>
            </div>
          }
        >
          <Switch
            label="Dictation"
            checked={settings.dictation}
            disabled={status?.available === false}
            onChange={set('dictation')}
          />
        </Row>
      </Card>

      <GroupTitle>Options</GroupTitle>
      <Card>
        <Row setting="dictation-key" icon={<Keyboard size={16} />} description="Hold it to talk. Pressed with another key, it works as usual.">
          <Select value={settings.dictationKey} options={KEYS} onChange={set('dictationKey')} className="w-44" />
        </Row>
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
      </Card>
    </SettingsPage>
  )
}

function StatusLine({ status, enabled }: { status: DictationStatus; enabled: boolean }) {
  if (!status.available) return <>Needs a Mac with Apple Silicon.</>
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
