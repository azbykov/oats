import { Globe } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import type { DictationKey, DictationPillView, Settings } from '../../../../common/types'
import { PillBody } from '../DictationPill'
import { isMac } from '../../lib/platform'

// The top of the Dictation settings page: a dictation played over and over, so it's clear what
// the feature does before turning it on. The key goes down, the pill listens, the text comes in
// where the cursor is. Nothing records: it's a loop of timers over the real pill. With reduced
// motion it stands still on the typed text.

type Phase = 'idle' | 'listening' | 'transcribing' | 'typing' | 'done' | 'clearing'

const SCRIPT: [Phase, number][] = [
  ['idle', 900],
  ['listening', 2400],
  ['transcribing', 700],
  ['typing', 1700],
  ['done', 1500],
  ['clearing', 350]
]

const SENTENCES = {
  en: ['Can you send me the notes from today’s call?', 'Let’s move the review to Thursday at three.'],
  ru: ['Пришли, пожалуйста, итоги сегодняшней встречи.', 'Давай перенесём созвон на четверг, на три часа.']
}

// Each language in turn when both are on: the demo shows that it tells them apart.
function sentences(language: Settings['dictationLanguage']): string[] {
  if (language === 'auto') return [SENTENCES.en[0], SENTENCES.ru[0], SENTENCES.en[1], SENTENCES.ru[1]]
  return SENTENCES[language]
}

const BARS = Array.from({ length: 30 }, (_, i) => 0.3 + 0.7 * Math.abs(Math.sin(i * 1.7) * Math.sin(i * 0.55 + 1)))

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function DictationDemo({ dictationKey, language }: { dictationKey: DictationKey; language: Settings['dictationLanguage'] }) {
  const [still] = useState(reducedMotion)
  const [step, setStep] = useState(still ? 4 : 0)
  const [round, setRound] = useState(0)
  const [level, setLevel] = useState(0.4)

  const list = sentences(language)
  const sentence = list[round % list.length]
  const phase = SCRIPT[step][0]

  useEffect(() => setRound(0), [language])

  useEffect(() => {
    if (still) return
    const timer = setTimeout(() => {
      if (step === SCRIPT.length - 1) setRound((r) => r + 1)
      setStep((step + 1) % SCRIPT.length)
    }, SCRIPT[step][1])
    return () => clearTimeout(timer)
  }, [step, still])

  // The bars in the pill follow a made-up voice while the key is held.
  useEffect(() => {
    if (phase !== 'listening') return
    const timer = setInterval(() => setLevel(0.2 + 0.6 * Math.random()), 110)
    return () => clearInterval(timer)
  }, [phase])

  const pill: DictationPillView | null =
    phase === 'listening' ? { mode: 'recording', locked: false } : phase === 'transcribing' ? { mode: 'transcribing' } : null
  const typed = phase === 'typing' || phase === 'done' || phase === 'clearing'
  const heard = phase === 'listening' || phase === 'transcribing'

  return (
    <div
      className="dictation-demo relative h-[200px] overflow-hidden bg-surface-window select-none"
      role="img"
      aria-label="Hold the key, speak and let go: the text is typed where the cursor is."
    >
      {/* Some app's window, cut off by the bottom of the card; the key sits on the desk beside it. */}
      <div className="absolute top-6 right-8 -bottom-px left-[112px] rounded-t-xl bg-surface-elevated shadow-sm ring-1 ring-hairline">
        <div className="flex items-center gap-1.5 border-b border-hairline px-3.5 py-2.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-2.5 rounded-full bg-fill-soft-hover" />
          ))}
          <span className="ml-2 text-xs text-ink-tertiary">New message</span>
        </div>
        <div className="flex min-h-[26px] items-center px-4 pt-4 text-[15px] leading-[26px] text-ink-primary">
          {typed && (
            <span
              className="transition-opacity duration-300"
              style={{ opacity: phase === 'clearing' ? 0 : 1 }}
              key={`${round}-${sentence}`}
            >
              {sentence.split(' ').map((word, i) => (
                <Fragment key={i}>
                  {i > 0 && ' '}
                  <span
                    className="inline-block"
                    style={{ animation: `dictation-demo-word 360ms ease-out ${i * 70}ms both` }}
                  >
                    {word}
                  </span>
                </Fragment>
              ))}
            </span>
          )}
          <span
            className="ml-px inline-block h-[18px] w-[1.5px] shrink-0 bg-ink-strong"
            style={{ animation: heard ? undefined : 'dictation-demo-caret 1.1s steps(1) infinite' }}
          />
          {heard && <Waveform fading={phase === 'transcribing'} />}
        </div>
      </div>

      <Keycap dictationKey={dictationKey} pressed={phase === 'listening'} />

      <div className="absolute right-8 bottom-5 left-[112px] flex justify-center">
        {pill && <PillBody view={pill} level={level} />}
      </div>
    </div>
  )
}

/** Gray bars where the words will go, one more every few tenths of a second as the voice goes on. */
function Waveform({ fading }: { fading: boolean }) {
  const step = SCRIPT.find(([p]) => p === 'listening')![1] / BARS.length
  return (
    <span className="ml-2 flex h-[18px] items-center gap-[3px] transition-opacity duration-300" style={{ opacity: fading ? 0.4 : 1 }}>
      {BARS.map((h, i) => (
        <span
          key={i}
          className="w-[2px] rounded-full bg-ink-tertiary"
          style={{ height: `${h * 100}%`, animation: `dictation-demo-bar 200ms ease-out ${i * step}ms both` }}
        />
      ))}
    </span>
  )
}

const KEYCAPS: Record<DictationKey, { symbol: string; word: string }> = isMac
  ? { rightOption: { symbol: '⌥', word: 'option' }, rightCommand: { symbol: '⌘', word: 'command' }, fn: { symbol: '', word: 'fn' } }
  : { rightOption: { symbol: '', word: 'alt' }, rightCommand: { symbol: '', word: 'ctrl' }, fn: { symbol: '', word: 'alt' } }

/** The key from the settings, as it looks on this keyboard; it goes down while the demo talks. */
function Keycap({ dictationKey: setting, pressed }: { dictationKey: DictationKey; pressed: boolean }) {
  // Windows has no Fn to listen to: right Alt stands in for it.
  const dictationKey = !isMac && setting === 'fn' ? 'rightOption' : setting
  const cap = KEYCAPS[dictationKey]
  return (
    <div
      className={`absolute bottom-5 left-8 flex h-10 w-[58px] flex-col justify-between rounded-lg border border-hairline px-1.5 py-1 text-[10px] leading-none text-ink-secondary transition-all duration-100 ${
        pressed
          ? 'translate-y-px bg-fill-soft-hover shadow-none'
          : 'bg-surface-elevated shadow-[0_1px_0_var(--color-hairline),0_2px_4px_rgba(0,0,0,0.06)]'
      } ${dictationKey === 'fn' ? 'items-start' : 'items-end'}`}
      aria-hidden
    >
      {dictationKey === 'fn' ? <Globe size={10} /> : <span className="text-[12px]">{cap.symbol}</span>}
      <span>{cap.word}</span>
    </div>
  )
}
