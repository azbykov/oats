import { EyeOff, FileText, X } from 'lucide-react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import type { AiProvider, SentRequest } from '../../../../common/types'
import { decide, openSent } from '../../lib/hidden'
import { dayLabel, timeLabel } from '../../lib/format'
import { thisComputer } from '../../lib/platform'
import { useStore } from '../../lib/store'
import { Button, IconButton } from '../ui'
import { input } from './controls'
import { SubPage } from './dictation/shared'
import { Card, GroupTitle, NavRow, Row, SettingsPage } from './kit'

// What the user can see and say about hiding names (main/anonymizer). There is no switch here on
// purpose: every request goes through it.

const MAX = 1000
/** Forms shown before "and N more". */
const SHOWN = 8

export function PrivacyPage() {
  const sub = useStore((s) => (s.route.view === 'settings' ? s.route.sub : undefined))
  return sub === 'sent' ? <SentPage /> : <MainPage />
}

/** The forms each word is hidden in, asked for as the words change. */
function useForms(words: string[]) {
  const [forms, setForms] = useState<Record<string, string[]>>({})
  const key = words.join('\n')
  useEffect(() => {
    if (!key) return
    let stale = false
    const asked = key.split('\n')
    const timer = window.setTimeout(() => {
      window.oats
        .hiddenForms(asked)
        .then((all) => !stale && setForms(Object.fromEntries(asked.map((w, i) => [w, all[i]]))))
        // Only the preview is missing; the words are hidden all the same.
        .catch(() => {})
    }, 150)
    return () => {
      stale = true
      window.clearTimeout(timer)
    }
  }, [key])
  return forms
}

function Forms({ forms }: { forms?: string[] }) {
  const [all, setAll] = useState(false)
  if (!forms) return null
  const others = forms.slice(1)
  if (!others.length) return <>With any ending</>
  const shown = all ? others : others.slice(0, SHOWN)
  return (
    <>
      Also {shown.join(', ')}
      {shown.length < others.length && (
        <>
          {' '}
          <button type="button" className="cursor-default underline hover:text-ink-accent" onClick={() => setAll(true)}>
            and {others.length - shown.length} more
          </button>
        </>
      )}
    </>
  )
}

function MainPage() {
  const hidden = useStore((s) => s.data!.settings.hiddenWords)
  const allowed = useStore((s) => s.data!.settings.allowedWords)
  const update = useStore((s) => s.updateSettings)
  const [word, setWord] = useState('')
  const typed = word.trim().replace(/\s+/g, ' ')
  const valid = /[\p{L}\p{N}]{2}/u.test(typed)
  const preview = useForms(valid ? [typed] : [])
  const forms = useForms(hidden)

  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!valid || hidden.length >= MAX) return
    decide({ hide: [typed] })
    setWord('')
  }

  return (
    <SettingsPage title="Privacy">
      <Card>
        <Row
          setting="names-hidden"
          icon={<EyeOff size={16} />}
          description={`Names, contacts, workplaces and small places become labels like ⟦P1⟧ before a request leaves ${thisComputer}, and turn back into names in the reply. A rare name can slip through, and what a person tells about themselves is still sent.`}
        />
        <NavRow
          setting="last-sent"
          icon={<FileText size={16} />}
          description="The last request, word for word. Kept until you quit the app."
          onClick={openSent}
        />
      </Card>

      <div data-setting-id="always-hide" className="mb-6 outline-none">
        <GroupTitle>Always hide</GroupTitle>
        <Card>
          <form onSubmit={add} className="flex flex-col gap-2 p-4">
            <div className="flex gap-2">
              <input
                className={input}
                aria-label="Word to hide"
                value={word}
                maxLength={100}
                onChange={(e) => setWord(e.target.value)}
                placeholder="A name, a place or a company"
              />
              <Button type="submit" variant="accent" className="h-9" disabled={!valid || hidden.length >= MAX}>
                Hide
              </Button>
            </div>
            <div className="min-h-4 text-xs leading-4 text-ink-tertiary">
              {valid && preview[typed] ? <Forms key={typed} forms={preview[typed]} /> : 'Every form of the word is hidden too.'}
            </div>
          </form>
          {hidden.map((w) => (
            <WordRow key={w} word={w} label={`Stop hiding ${w}`} onRemove={() => update({ hiddenWords: hidden.filter((x) => x !== w) })}>
              <Forms forms={forms[w]} />
            </WordRow>
          ))}
        </Card>
      </div>

      {allowed.length > 0 && (
        <div data-setting-id="not-names" className="outline-none">
          <GroupTitle>Not names</GroupTitle>
          <Card>
            {allowed.map((w) => (
              <WordRow key={w} word={w} label={`Remove ${w}`} onRemove={() => update({ allowedWords: allowed.filter((x) => x !== w) })} />
            ))}
          </Card>
          <p className="mt-2 px-2 text-xs text-ink-tertiary">Sent as they are. People from your notes are hidden anyway.</p>
        </div>
      )}
    </SettingsPage>
  )
}

function WordRow({ word, label, onRemove, children }: { word: string; label: string; onRemove: () => void; children?: ReactNode }) {
  return (
    <div className="relative flex items-start gap-3 px-4 py-2.5 first:[&>.settings-divider]:hidden">
      <div className="settings-divider pointer-events-none absolute inset-x-4 top-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-px py-[3px]">
        <div className="text-[13px] leading-[18px] break-words text-ink-primary">{word}</div>
        {children && <div className="text-xs leading-4 text-ink-secondary">{children}</div>}
      </div>
      <IconButton size="sm" label={label} onClick={onRemove}>
        <X size={14} />
      </IconButton>
    </div>
  )
}

const TO: Record<AiProvider, string> = {
  anthropic: 'the Claude API',
  openai: 'the OpenAI API',
  'claude-cli': 'Claude Code',
  'codex-cli': 'Codex'
}

function SentPage() {
  // undefined: not read yet.
  const [sent, setSent] = useState<SentRequest | null | undefined>()
  useEffect(() => {
    window.oats.lastSent().then(setSent, () => setSent(null))
  }, [])
  const { navigate } = useStore.getState()
  return (
    <SubPage
      title="What was sent"
      back={{ label: 'Privacy', open: () => navigate({ view: 'settings', tab: 'privacy' }) }}
      description={sent && `${dayLabel(sent.at)}, ${timeLabel(sent.at)}, to ${TO[sent.to]}.`}
    >
      {sent === null && <p className="px-2 text-[13px] text-ink-tertiary">Nothing yet since the app was opened. Generate notes or ask a question first.</p>}
      {sent?.messages.map((m, i) => (
        <Part key={i} title={m.role === 'user' ? 'Request' : 'Earlier answer'} text={m.content} />
      ))}
      {sent && <Part title="Instructions" text={sent.system} />}
    </SubPage>
  )
}

function Part({ title, text }: { title: string; text: string }) {
  return (
    <>
      <GroupTitle>{title}</GroupTitle>
      <Card>
        <div className="p-4 text-[13px] leading-5 break-words whitespace-pre-wrap text-ink-primary select-text">
          {text.split(/(⟦[^⟧\n]*⟧)/).map((s, i) =>
            i % 2 ? (
              <mark key={i} className="rounded bg-(--fill-mark) px-0.5 text-inherit">
                {s}
              </mark>
            ) : (
              s
            )
          )}
        </div>
      </Card>
    </>
  )
}
