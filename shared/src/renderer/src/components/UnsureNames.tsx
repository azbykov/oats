import { EyeOff } from 'lucide-react'
import { useState } from 'react'
import { decide } from '../lib/hidden'
import { Button } from './ui'

// The questions about hiding names that come up where a request is made: words that look like
// names, before it goes out, and a word that stopped it.

/** Asked before a session is sent: every word is hidden unless the user takes it off. */
export function UnsureNamesBar({
  words,
  action = 'generate',
  className = '',
  onDone,
  onCancel
}: {
  words: string[]
  /** What happens once the user has decided. */
  action?: 'generate' | 'send'
  className?: string
  onDone: () => void
  onCancel: () => void
}) {
  const [kept, setKept] = useState<string[]>([])
  const toggle = (w: string) => setKept((k) => (k.includes(w) ? k.filter((x) => x !== w) : [...k, w]))
  return (
    <div role="group" aria-label="Words that look like names" className={`rounded-xl border border-hairline bg-surface-elevated p-3.5 select-none ${className}`}>
      <div className="text-[13px] font-medium text-ink-primary">
        {words.length === 1 ? 'Is this a name?' : 'Are these names?'}
      </div>
      <p className="mt-0.5 text-xs text-ink-secondary">
        This hasn’t been sent yet. Checked words will be hidden from the model, now and in later sessions. Uncheck the ones that give nobody away.
      </p>
      <div className="mt-3 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
        {words.map((w) => (
          <label
            key={w}
            className={`inline-flex h-7 cursor-default items-center gap-1.5 rounded-lg border border-hairline px-2 text-[13px] hover:bg-fill-soft ${kept.includes(w) ? 'text-ink-secondary' : 'text-ink-primary'}`}
          >
            <input type="checkbox" className="accent-(--fill-accent)" checked={!kept.includes(w)} onChange={() => toggle(w)} />
            {w}
          </label>
        ))}
      </div>
      <div className="mt-3 flex justify-end gap-1.5">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant="accent"
          size="sm"
          onClick={() => {
            decide({ hide: words.filter((w) => !kept.includes(w)), allow: kept })
            onDone()
          }}
        >
          {kept.length === words.length ? action[0].toUpperCase() + action.slice(1) : `Hide and ${action}`}
        </Button>
      </div>
    </div>
  )
}

/** Under an error about a word that could not be hidden: put it on the list, or say it is no name. */
export function UnhiddenActions({ word, onDone }: { word: string; onDone: () => void }) {
  const answer = (words: { hide?: string[]; allow?: string[] }) => () => {
    decide(words)
    onDone()
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      <Button variant="outline" size="sm" onClick={answer({ hide: [word] })}>
        <EyeOff size={14} /> Always hide “{word}”
      </Button>
      <Button variant="ghost" size="sm" onClick={answer({ allow: [word] })}>
        Not a name, send it
      </Button>
    </div>
  )
}
