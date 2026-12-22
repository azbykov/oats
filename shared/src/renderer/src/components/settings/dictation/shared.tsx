import { ArrowLeft } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { DictationEntry } from '../../../../../common/types'
import { dayLabel, timeLabel } from '../../../lib/format'
import { useStore } from '../../../lib/store'

// What the Dictation page and the pages inside it share.

export type DictationSub = 'history' | 'dictionary' | 'replacements' | 'styles'

export const openSub = (sub?: DictationSub) => useStore.getState().navigate({ view: 'settings', tab: 'dictation', sub })

/** A page inside Dictation, laid out like SettingsPage, with the way back above the title and an action beside it. */
export function SubPage({
  title,
  description,
  action,
  back = { label: 'Typing (Spelt)', open: () => openSub() },
  children
}: {
  title: string
  description?: ReactNode
  action?: ReactNode
  back?: { label: string; open: () => void }
  children: ReactNode
}) {
  return (
    <div className="mx-auto w-full max-w-2xl px-6 pt-3 pb-16">
      <button
        type="button"
        onClick={back.open}
        className="mb-1 ml-0.5 flex h-7 cursor-default items-center gap-1.5 rounded-lg px-1.5 text-[13px] text-ink-secondary hover:bg-fill-soft hover:text-ink-primary"
      >
        <ArrowLeft size={14} />
        {back.label}
      </button>
      <div className="mb-5 flex items-start gap-4 px-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="font-display text-h2 font-light text-ink-strong">{title}</h1>
          {description && <div className="text-[13px] text-ink-secondary">{description}</div>}
        </div>
        {action && <div className="flex shrink-0 items-center gap-2 pt-1.5">{action}</div>}
      </div>
      {children}
    </div>
  )
}

/** The history, latest first, kept fresh as dictations come in or are deleted. */
export function useDictationHistory(limit?: number) {
  const [entries, setEntries] = useState<DictationEntry[] | null>(null)
  const load = useCallback(() => {
    window.oats.getDictationHistory(limit).then(setEntries)
  }, [limit])
  useEffect(() => {
    load()
    return window.oats.onDictationHistoryChanged(load)
  }, [load])
  return entries
}

/** "Today", "Yesterday" or the date, then the time: how a dictation is dated in a list. */
export const shortDate = (iso: string) => {
  const day = dayLabel(iso)
  return day === 'Today' || day === 'Yesterday'
    ? timeLabel(iso)
    : new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** Comma-separated words in a field, as a list. */
export const splitList = (value: string) =>
  value
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
