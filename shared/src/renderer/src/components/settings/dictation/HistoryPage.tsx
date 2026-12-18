import { Check, Copy, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { DictationEntry } from '../../../../../common/types'
import { dayLabel, timeLabel } from '../../../lib/format'
import { Button, IconButton } from '../../ui'
import { Card, GroupTitle } from '../kit'
import { SubPage, useDictationHistory } from './shared'

// Everything dictated, by day, latest first, like Granola's "Your voice typing history". The text
// is what was typed, after the dictionary, replacements and style; there is no audio to retry from.

export function HistoryPage() {
  const entries = useDictationHistory()
  const days = groupByDay(entries ?? [])

  const clear = () => {
    if (confirm('Clear your dictation history? This can’t be undone.')) window.oats.deleteDictations()
  }

  return (
    <SubPage
      title="History"
      description="What you dictated, as it was typed. It stays on this Mac, in the encrypted database."
      action={
        entries && entries.length > 0 ? (
          <Button variant="outline" size="sm" onClick={clear}>
            Clear all
          </Button>
        ) : undefined
      }
    >
      {entries && entries.length === 0 && (
        <p className="px-2 text-[13px] text-ink-tertiary">Nothing yet. What you dictate will show up here.</p>
      )}
      {days.map(({ label, items }) => (
        <div key={label} className="mb-6 last:mb-0">
          <GroupTitle>{label}</GroupTitle>
          <Card>
            {items.map((e) => (
              <HistoryRow key={e.id} entry={e} />
            ))}
          </Card>
        </div>
      ))}
    </SubPage>
  )
}

function HistoryRow({ entry }: { entry: DictationEntry }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(entry.text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="group/row relative flex gap-4 px-4 py-3">
      <div className="settings-divider pointer-events-none absolute inset-x-4 top-0 group-first/row:hidden" />
      <div className="w-16 shrink-0 pt-px text-xs leading-5 text-ink-tertiary tabular-nums">{timeLabel(entry.createdAt)}</div>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="text-[13px] leading-5 whitespace-pre-wrap text-ink-primary select-text">{entry.text}</div>
        {entry.app && <div className="text-xs text-ink-tertiary">{entry.app}</div>}
      </div>
      <div className="flex shrink-0 items-start gap-0.5 opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100">
        <IconButton size="sm" label={copied ? 'Copied' : 'Copy'} onClick={copy}>
          {copied ? <Check size={14} /> : <Copy size={14} />}
        </IconButton>
        <IconButton size="sm" label="Delete" onClick={() => window.oats.deleteDictations([entry.id])}>
          <Trash2 size={14} />
        </IconButton>
      </div>
    </div>
  )
}

function groupByDay(entries: DictationEntry[]) {
  const days: { label: string; items: DictationEntry[] }[] = []
  for (const e of entries) {
    const label = dayLabel(e.createdAt)
    const last = days.at(-1)
    if (last?.label === label) last.items.push(e)
    else days.push({ label, items: [e] })
  }
  return days
}
