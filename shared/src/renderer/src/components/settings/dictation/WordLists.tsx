import { ArrowRight, Pencil, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import type { DictationReplacement, DictationTerm } from '../../../../../common/types'
import { useStore } from '../../../lib/store'
import { Button, IconButton } from '../../ui'
import { input } from '../controls'
import { Card, GroupTitle } from '../kit'
import { splitList, SubPage } from './shared'

// The dictionary and the replacements, as in Granola: a form on top, the list under it. Both are
// applied by SpeltCore before the text is typed (TextRules.swift): a term replaces how the model
// heard it, a replacement types its text when the phrase is said.

const MAX = 300

export function DictionaryPage() {
  const terms = useStore((s) => s.data!.settings.dictationDictionary)
  const update = useStore((s) => s.updateSettings)
  const save = (dictationDictionary: DictationTerm[]) => update({ dictationDictionary })
  const [editing, setEditing] = useState<number | null>(null)
  const [term, setTerm] = useState('')
  const [heard, setHeard] = useState('')

  const reset = () => {
    setEditing(null)
    setTerm('')
    setHeard('')
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const entry = { term: term.trim(), heardAs: splitList(heard) }
    if (!entry.term) return
    const others = terms.filter((t, i) => i !== editing && t.term.toLowerCase() !== entry.term.toLowerCase())
    save(editing === null ? [entry, ...others] : terms.map((t, i) => (i === editing ? entry : t)))
    reset()
  }
  const edit = (i: number) => {
    setEditing(i)
    setTerm(terms[i].term)
    setHeard(terms[i].heardAs.join(', '))
  }

  return (
    <SubPage
      title="Dictionary"
      description="Names and terms the way you spell them. Add how the model writes them when it gets them wrong, and Oats types your spelling instead."
    >
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-2.5 p-4">
          <div className="grid grid-cols-[1fr_1.4fr] gap-2">
            <label className="flex flex-col gap-1 text-xs text-ink-secondary">
              Term
              <input className={input} value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Granola" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-secondary">
              Heard as, optional
              <input
                className={input}
                value={heard}
                onChange={(e) => setHeard(e.target.value)}
                placeholder="Гранола, granular"
              />
            </label>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-ink-tertiary">Separate spellings with commas. The term in any case is fixed too.</span>
            <div className="flex gap-2">
              {editing !== null && (
                <Button type="button" variant="ghost" size="sm" onClick={reset}>
                  Cancel
                </Button>
              )}
              <Button type="submit" variant="accent" size="sm" disabled={!term.trim() || (editing === null && terms.length >= MAX)}>
                {editing === null ? 'Add term' : 'Save'}
              </Button>
            </div>
          </div>
        </form>
      </Card>

      {terms.length > 0 && (
        <>
          <GroupTitle>{terms.length === 1 ? '1 term' : `${terms.length} terms`}</GroupTitle>
          <Card>
            {terms.map((t, i) => (
              <ListRow
                key={`${t.term}-${i}`}
                left={<Chip>{t.term}</Chip>}
                right={
                  t.heardAs.length > 0 ? (
                    <span className="text-ink-secondary">
                      <span className="text-ink-tertiary">heard as </span>
                      {t.heardAs.join(', ')}
                    </span>
                  ) : undefined
                }
                onEdit={() => edit(i)}
                onDelete={() => save(terms.filter((_, j) => j !== i))}
                label={t.term}
              />
            ))}
          </Card>
        </>
      )}
    </SubPage>
  )
}

export function ReplacementsPage() {
  const items = useStore((s) => s.data!.settings.dictationReplacements)
  const update = useStore((s) => s.updateSettings)
  const save = (dictationReplacements: DictationReplacement[]) => update({ dictationReplacements })
  const [editing, setEditing] = useState<number | null>(null)
  const [say, setSay] = useState('')
  const [text, setText] = useState('')

  const reset = () => {
    setEditing(null)
    setSay('')
    setText('')
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const entry = { say: say.trim(), text }
    if (!entry.say || !entry.text.trim()) return
    const others = items.filter((r, i) => i !== editing && r.say.toLowerCase() !== entry.say.toLowerCase())
    save(editing === null ? [entry, ...others] : items.map((r, i) => (i === editing ? entry : r)))
    reset()
  }
  const edit = (i: number) => {
    setEditing(i)
    setSay(items[i].say)
    setText(items[i].text)
  }

  return (
    <SubPage
      title="Replacements"
      description="Say a phrase while you dictate, and Oats types your saved text. Say “my email” to type your email address."
    >
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-2.5 p-4">
          <label className="flex flex-col gap-1 text-xs text-ink-secondary">
            When you say
            <input className={input} value={say} onChange={(e) => setSay(e.target.value)} placeholder="my email" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-ink-secondary">
            Oats types
            <textarea
              className={`${input} h-auto! min-h-[72px] resize-y py-2 leading-5`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="name@example.com"
            />
          </label>
          <div className="flex justify-end gap-2">
            {editing !== null && (
              <Button type="button" variant="ghost" size="sm" onClick={reset}>
                Cancel
              </Button>
            )}
            <Button
              type="submit"
              variant="accent"
              size="sm"
              disabled={!say.trim() || !text.trim() || (editing === null && items.length >= MAX)}
            >
              {editing === null ? 'Add replacement' : 'Save'}
            </Button>
          </div>
        </form>
      </Card>

      {items.length > 0 && (
        <>
          <GroupTitle>{items.length === 1 ? '1 replacement' : `${items.length} replacements`}</GroupTitle>
          <Card>
            {items.map((r, i) => (
              <ListRow
                key={`${r.say}-${i}`}
                left={<Chip>{r.say}</Chip>}
                right={<span className="line-clamp-2 whitespace-pre-wrap text-ink-secondary">{r.text}</span>}
                arrow
                onEdit={() => edit(i)}
                onDelete={() => save(items.filter((_, j) => j !== i))}
                label={r.say}
              />
            ))}
          </Card>
        </>
      )}
    </SubPage>
  )
}

function Chip({ children }: { children: string }) {
  return <span className="max-w-[40%] shrink-0 truncate rounded-md bg-fill-soft px-1.5 py-0.5 text-ink-primary">{children}</span>
}

function ListRow({
  left,
  right,
  arrow,
  label,
  onEdit,
  onDelete
}: {
  left: React.ReactNode
  right?: React.ReactNode
  arrow?: boolean
  label: string
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <div className="group/row relative flex items-start gap-3 px-4 py-2.5 text-[13px] leading-5">
      <div className="settings-divider pointer-events-none absolute inset-x-4 top-0 group-first/row:hidden" />
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {left}
        {arrow && <ArrowRight size={14} className="mt-[3px] shrink-0 text-ink-tertiary" />}
        {right && <div className="min-w-0 flex-1 py-0.5 leading-4">{right}</div>}
      </div>
      <div className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100">
        <IconButton size="sm" label={`Edit ${label}`} onClick={onEdit}>
          <Pencil size={14} />
        </IconButton>
        <IconButton size="sm" label={`Delete ${label}`} onClick={onDelete}>
          <Trash2 size={14} />
        </IconButton>
      </div>
    </div>
  )
}
