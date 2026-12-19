import { AtSign, Bot, MessageCircle, MessagesSquare } from 'lucide-react'
import type { ReactNode } from 'react'
import type { DictationAppKind, DictationStyle } from '../../../../../common/types'
import { useStore } from '../../../lib/store'
import { Card, GroupTitle } from '../kit'
import { SubPage } from './shared'

// A style for each kind of app, as in Granola: it changes capital letters and punctuation, not
// words. SpeltCore applies it before typing (TextStyle in TextRules.swift); `styled` below is the
// same rules for the preview only.

const STYLES: { id: DictationStyle; label: string; description: string }[] = [
  { id: 'formal', label: 'Formal', description: 'Capital letters and full punctuation' },
  { id: 'casual', label: 'Casual', description: 'Capital letters, no full stop at the end' },
  { id: 'very_casual', label: 'Very casual', description: 'All lowercase, no full stops' },
  { id: 'excited', label: 'Excited', description: 'Exclamation marks for full stops' }
]

const KINDS: { id: DictationAppKind; label: string; apps: string; icon: ReactNode; sample: string }[] = [
  {
    id: 'email',
    label: 'Email',
    apps: 'Mail, Outlook, Spark, Gmail in a browser',
    icon: <AtSign size={16} />,
    sample: 'Thanks for your time today. I’ve shared the notes and will send the proposal on Friday.'
  },
  {
    id: 'work',
    label: 'Work messages',
    apps: 'Slack, Teams, Discord',
    icon: <MessagesSquare size={16} />,
    sample: 'The notes from the review are in the team folder. Could you take the first two action items?'
  },
  {
    id: 'personal',
    label: 'Personal messages',
    apps: 'Messages, Telegram, WhatsApp, Signal',
    icon: <MessageCircle size={16} />,
    sample: 'Running ten minutes late. Save me a seat.'
  },
  {
    id: 'ai',
    label: 'AI chats',
    apps: 'Claude, ChatGPT, Oats',
    icon: <Bot size={16} />,
    sample: 'Summarize my call with Dana. Then list the next steps.'
  }
]

export function StylesPage() {
  const styles = useStore((s) => s.data!.settings.dictationStyles)
  const update = useStore((s) => s.updateSettings)
  const choose = (kind: DictationAppKind, style: DictationStyle) => update({ dictationStyles: { ...styles, [kind]: style } })

  return (
    <SubPage
      title="Styles"
      description="Choose a writing style for each kind of app. Styles change capital letters and punctuation, not your words. In a browser, Oats tells the site by the window title. Other apps get the text as it was heard."
    >
      {KINDS.map((kind) => {
        const current = styles[kind.id] ?? 'formal'
        return (
          <div key={kind.id} className="mb-6 last:mb-0">
            <GroupTitle>{kind.label}</GroupTitle>
            <Card>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1.1fr]">
                <div role="radiogroup" aria-label={kind.label} className="flex flex-col gap-0.5 p-2">
                  {STYLES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      role="radio"
                      aria-checked={current === s.id}
                      onClick={() => choose(kind.id, s.id)}
                      className={`flex cursor-default items-start gap-2.5 rounded-lg px-2.5 py-2 text-left ${
                        current === s.id ? 'bg-fill-soft-hover' : 'hover:bg-fill-soft'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border ${
                          current === s.id ? 'border-transparent bg-fill-accent' : 'border-ink-tertiary'
                        }`}
                      >
                        {current === s.id && <span className="size-1.5 rounded-full bg-white" />}
                      </span>
                      <span className="flex flex-col gap-px">
                        <span className="text-[13px] leading-[18px] text-ink-primary">{s.label}</span>
                        <span className="text-xs leading-4 text-ink-secondary">{s.description}</span>
                      </span>
                    </button>
                  ))}
                </div>
                <div className="flex flex-col justify-center gap-3 border-t border-hairline bg-surface-window p-5 sm:border-t-0 sm:border-l">
                  <div className="flex items-center gap-2 text-xs text-ink-secondary">
                    <span className="text-ink-tertiary">{kind.icon}</span>
                    {kind.apps}
                  </div>
                  <div className="rounded-xl bg-surface-elevated px-3.5 py-2.5 text-[13px] leading-5 text-ink-primary shadow-sm ring-1 ring-hairline">
                    {styled(kind.sample, current)}
                  </div>
                </div>
              </div>
            </Card>
          </div>
        )
      })}
    </SubPage>
  )
}

const PRONOUN_I = new Set(['I', 'I’m', "I'm", 'I’ve', "I've", 'I’ll', "I'll", 'I’d', "I'd"])

/** TextStyle.apply from TextRules.swift, for the preview. */
export function styled(text: string, style: DictationStyle): string {
  const runOn = (t: string) =>
    t.replace(/(?<!\.)\.(\s+)(\p{L}[\p{L}'’]*)/gu, (_m, space: string, word: string) => {
      const rest = word.slice(1)
      const lower = !PRONOUN_I.has(word) && rest === rest.toLowerCase()
      return `,${space}${lower ? word[0].toLowerCase() + rest : word}`
    })
  const dropFinalStop = (t: string) => {
    const s = t.trim()
    return s.endsWith('.') && !s.endsWith('..') ? s.slice(0, -1) : s
  }
  switch (style) {
    case 'formal':
      return text
    case 'casual':
      return dropFinalStop(runOn(text))
    case 'very_casual':
      return dropFinalStop(runOn(text)).toLowerCase()
    case 'excited':
      return text.replace(/(?<!\.)\.(?![.\p{N}])/gu, '!')
  }
}
