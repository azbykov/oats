import { Bot } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { GIGAAM_SIZE } from '../../../../common/asr-models'
import type { CliModel, CliStatus, GigaAMStatus, RussianEngine, SemanticStatus, WhisperModel } from '../../../../common/types'
import { isMac, thisComputer } from '../../lib/platform'
import { Button } from '../ui'
import { Row } from './kit'

// Controls the settings pages share, and that setup reuses.

export const MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' }
]

export const LANGUAGES = [
  { id: 'multi', label: 'Auto (multilingual)' },
  { id: 'en', label: 'English' },
  { id: 'ru', label: 'Русский' },
  { id: 'es', label: 'Español' },
  { id: 'de', label: 'Deutsch' },
  { id: 'fr', label: 'Français' },
  { id: 'pt', label: 'Português' },
  { id: 'it', label: 'Italiano' },
  { id: 'nl', label: 'Nederlands' },
  { id: 'ja', label: '日本語' }
]

export const input =
  'h-9 w-full rounded-lg border border-hairline bg-fill-input px-3 text-[13px] text-ink-primary outline-none focus:border-ink-accent'

/** For selects on the right of a row. */
export const select =
  'h-8 w-52 rounded-lg border border-hairline bg-fill-input px-2.5 text-[13px] text-ink-primary outline-none focus:border-ink-accent'

export function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault()
        window.oats.openExternal(href)
      }}
      className="text-ink-accent underline underline-offset-2"
    >
      {children}
    </a>
  )
}

export function SemanticSearchModel() {
  const [s, setS] = useState<SemanticStatus | null>(null)
  useEffect(() => {
    window.oats.getSemanticStatus().then(setS)
    return window.oats.onSemanticStatus(setS)
  }, [])
  if (!s) return null
  if (s.model === 'unavailable')
    return <div className="text-[13px] text-ink-tertiary">{s.error ?? `Not available on ${thisComputer}.`}</div>
  return (
    <div className="flex items-center gap-3 rounded-xl border border-hairline px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-ink-primary">
          multilingual-e5-small <span className="font-normal text-ink-tertiary">· 118 MB</span>
        </div>
        {s.model === 'downloading' && (
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-fill-soft">
              <div
                className="h-full rounded-full bg-fill-accent transition-[width]"
                style={{ width: `${Math.round((s.progress ?? 0) * 100)}%` }}
              />
            </div>
            <span className="text-[11px] text-ink-tertiary tabular-nums">{Math.round((s.progress ?? 0) * 100)}%</span>
          </div>
        )}
        {s.model === 'ready' && (
          <div className="mt-0.5 text-[12px] text-ink-tertiary">
            {s.indexed < s.total ? `Indexed ${s.indexed} of ${s.total} notes…` : `All ${s.total} notes indexed`}
          </div>
        )}
        {s.error && <div className="mt-1 text-[12px] text-ink-danger">{s.error}</div>}
      </div>
      {s.model === 'missing' && (
        <Button variant="outline" size="sm" onClick={() => window.oats.downloadSemanticModel()}>
          Download
        </Button>
      )}
      {s.model === 'ready' && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (confirm('Remove the model and the search index? Chat and ⌘K go back to word search.'))
              window.oats.removeSemanticModel()
          }}
        >
          Remove
        </Button>
      )}
    </div>
  )
}

export function WhisperModels({ selected, onSelect }: { selected: string; onSelect: (id: string) => void }) {
  const [models, setModels] = useState<WhisperModel[]>([])
  useEffect(() => {
    window.oats.listWhisperModels().then(setModels)
    return window.oats.onWhisperModels(setModels)
  }, [])

  return (
    <div className="flex flex-col gap-1">
      {models.map((m) => (
        <div
          key={m.id}
          onClick={() => onSelect(m.id)}
          className={`flex cursor-default items-center gap-3 rounded-xl border px-3 py-2 ${selected === m.id ? 'border-ink-accent bg-fill-accent-soft' : 'border-hairline hover:bg-fill-soft'}`}
        >
          <input type="radio" readOnly checked={selected === m.id} className="accent-[var(--fill-accent)]" />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-ink-primary">
              {m.label} <span className="font-normal text-ink-tertiary">· {m.size}</span>
            </div>
            {m.status === 'downloading' && (
              <div className="mt-1.5 flex items-center gap-2">
                <div className="h-1 flex-1 overflow-hidden rounded-full bg-fill-soft">
                  <div
                    className={`h-full rounded-full bg-fill-accent transition-[width] ${m.stage === 'compile' ? 'animate-pulse' : ''}`}
                    style={{ width: `${Math.round((m.stage === 'compile' ? 1 : (m.progress ?? 0)) * 100)}%` }}
                  />
                </div>
                <span className="text-[11px] text-ink-tertiary tabular-nums">
                  {m.stage === 'compile' ? (isMac ? 'Optimising for this Mac…' : 'Loading…') : `${Math.round((m.progress ?? 0) * 100)}%`}
                </span>
              </div>
            )}
            {m.error && <div className="mt-1 text-[12px] text-ink-danger">{m.error}</div>}
          </div>
          {m.status === 'ready' && <span className="text-[12px] text-ink-accent">Downloaded</span>}
          {m.status === 'missing' && (
            <Button
              variant="outline"
              size="sm"
              onClick={(e) => {
                e.stopPropagation()
                onSelect(m.id)
                window.oats.downloadWhisperModel(m.id)
              }}
            >
              Download
            </Button>
          )}
        </div>
      ))}
    </div>
  )
}

/** The engine for meetings in Russian: GigaAM (downloaded here if missing) or the Whisper model. */
export function RussianEngines({ selected, onSelect }: { selected: RussianEngine; onSelect: (e: RussianEngine) => void }) {
  const [gigaam, setGigaam] = useState<GigaAMStatus | null>(null)
  useEffect(() => {
    window.oats.gigaamStatus().then(setGigaam)
    return window.oats.onGigaAMStatus(setGigaam)
  }, [])
  if (!gigaam) return null

  const options: { id: RussianEngine; label: string; size?: string; hint: string }[] = [
    {
      id: 'gigaam',
      label: 'GigaAM v3',
      size: GIGAAM_SIZE,
      hint: 'About half the mistakes of Whisper on Russian speech, and it never makes up phrases over silence. Runs on the processor; the same model as Russian typing.'
    },
    { id: 'whisper', label: 'Whisper', hint: 'The Whisper model chosen above.' }
  ]
  return (
    <div className="flex flex-col gap-1">
      {options.map((o) => (
        <div
          key={o.id}
          onClick={() => onSelect(o.id)}
          className={`flex cursor-default items-center gap-3 rounded-xl border px-3 py-2 ${selected === o.id ? 'border-ink-accent bg-fill-accent-soft' : 'border-hairline hover:bg-fill-soft'}`}
        >
          <input type="radio" readOnly checked={selected === o.id} className="accent-[var(--fill-accent)]" />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-ink-primary">
              {o.label} {o.size && <span className="font-normal text-ink-tertiary">· {o.size}</span>}
            </div>
            <div className="text-[12px] text-ink-tertiary">{o.hint}</div>
            {o.id === 'gigaam' && gigaam.state === 'downloading' && (
              <div className="mt-1.5 flex items-center gap-2">
                <div className="h-1 flex-1 overflow-hidden rounded-full bg-fill-soft">
                  <div
                    className="h-full rounded-full bg-fill-accent transition-[width]"
                    style={{ width: `${Math.round((gigaam.progress ?? 0) * 100)}%` }}
                  />
                </div>
                <span className="text-[11px] text-ink-tertiary tabular-nums">{Math.round((gigaam.progress ?? 0) * 100)}%</span>
              </div>
            )}
            {o.id === 'gigaam' && gigaam.error && <div className="mt-1 text-[12px] text-ink-danger">{gigaam.error}</div>}
            {o.id === 'gigaam' && selected === 'gigaam' && gigaam.state === 'missing' && !gigaam.error && (
              <div className="mt-1 text-[12px] text-ink-secondary">Until it’s downloaded, meetings use Whisper.</div>
            )}
          </div>
          {o.id === 'gigaam' && gigaam.state === 'ready' && <span className="text-[12px] text-ink-accent">Downloaded</span>}
          {o.id === 'gigaam' && gigaam.state === 'missing' && (
            <Button
              variant="outline"
              size="sm"
              disabled={!gigaam.available}
              onClick={(e) => {
                e.stopPropagation()
                onSelect('gigaam')
                window.oats.downloadGigaAM()
              }}
            >
              Download
            </Button>
          )}
        </div>
      ))}
    </div>
  )
}

export function CliStatusLine({ kind }: { kind: 'claude' | 'codex' }) {
  const [status, setStatus] = useState<CliStatus | null>(null)
  const check = () => {
    setStatus(null)
    window.oats.cliStatus(kind).then(setStatus)
  }
  useEffect(check, [kind])
  return (
    <div className="flex items-center gap-3">
      <div
        className={`min-w-0 flex-1 text-[13px] ${
          !status ? 'text-ink-tertiary' : status.ok ? 'text-ink-primary' : 'text-ink-danger'
        }`}
      >
        {!status ? 'Checking…' : status.ok ? status.detail : status.message}
      </div>
      <Button variant="outline" onClick={check}>
        Check again
      </Button>
    </div>
  )
}

/** Codex's own model list; typing the name stays as a fallback when the CLI can't list them. */
export function CodexModelSelect({ value, onChange }: { value: string; onChange: (model: string) => void }) {
  const [models, setModels] = useState<CliModel[] | null>(null)
  useEffect(() => {
    window.oats.listCodexModels().then(setModels)
  }, [])
  const chosen = models?.find((m) => m.id === value)
  if (models && !models.length)
    return (
      <Row
        setting="codex-model"
        icon={<Bot size={16} />}
        description="Leave empty to use the Codex default."
        below={<input className={input} value={value} onChange={(e) => onChange(e.target.value.trim())} placeholder="Codex default" />}
      />
    )
  return (
    <Row
      setting="codex-model"
      icon={<Bot size={16} />}
      description={chosen?.description || 'The model Codex picks by default, or the one set in its config.'}
    >
      <select className={`${input} w-52!`} value={value} disabled={!models} onChange={(e) => onChange(e.target.value)}>
        <option value="">{models ? 'Codex default' : 'Loading models…'}</option>
        {models?.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
        {value && models && !chosen && <option value={value}>{value}</option>}
      </select>
    </Row>
  )
}

export function OpenAIModelInput({
  apiKey,
  value,
  onChange
}: {
  apiKey: string
  value: string
  onChange: (model: string) => void
}) {
  const [models, setModels] = useState<string[]>([])
  useEffect(() => {
    if (!apiKey) {
      setModels([])
      return
    }
    // Debounced so typing a key doesn't fire a request per keystroke.
    const t = window.setTimeout(() => window.oats.listOpenAIModels().then(setModels), 600)
    return () => window.clearTimeout(t)
  }, [apiKey])
  return (
    <>
      <input
        className={input}
        list="openai-models"
        value={value}
        onChange={(e) => onChange(e.target.value.trim())}
        placeholder="gpt-6.1-sol"
      />
      <datalist id="openai-models">
        {models.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
    </>
  )
}
