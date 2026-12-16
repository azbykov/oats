import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { IndicatorLayout, IndicatorView, Speaker } from '../../../common/types'
import { clock } from '../lib/format'
import { useClickThrough, useFloatingTheme } from './floating'
import { GrainSpinner } from './Logo'
import { DancingBars } from './ui'

// Content of the live indicator window (main/indicator.ts): a narrow capsule against the
// screen's right edge with the level and the time, like Granola's nub. A click brings the app
// forward on the note; a drag moves it up or down; on hover the live transcript opens beside it.

/** How far the pointer goes before a press becomes a drag rather than a click. */
const DRAG_THRESHOLD = 4
/** Hover this long before the transcript opens, and leave this long before it closes. */
const OPEN_DELAY_MS = 250
const CLOSE_DELAY_MS = 300
const CAPSULE_WIDTH = 46
const CAPSULE_HEIGHT = 56
const PANEL_WIDTH = 320
const PANEL_MAX_HEIGHT = 380
const GAP = 8

/** Re-renders every second while the clock runs. */
function useTicker(active: boolean) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!active) return
    const t = window.setInterval(() => setTick((x) => x + 1), 1000)
    return () => window.clearInterval(t)
  }, [active])
}

function useView() {
  const [view, setView] = useState<IndicatorView | null>(null)
  const [level, setLevel] = useState(0)
  const [layout, setLayout] = useState<IndicatorLayout>({ expanded: false, capsuleTop: 10 })
  useEffect(() => {
    window.oats.getIndicatorView().then((v) => v && setView(v))
    const offs = [
      window.oats.onIndicatorView(setView),
      window.oats.onIndicatorLevel(setLevel),
      window.oats.onIndicatorLayout(setLayout)
    ]
    return () => offs.forEach((off) => off())
  }, [])
  // The settings preview has no sound of its own.
  const preview = !!view?.preview
  useEffect(() => {
    if (!preview) return
    const t = window.setInterval(() => setLevel(0.15 + Math.random() * 0.5), 120)
    return () => window.clearInterval(t)
  }, [preview])
  return { view, level, layout }
}

/** Over the capsule or the transcript: the window widens after a moment and narrows a moment after leaving. */
function useHover() {
  const [hover, setHover] = useState(false)
  useEffect(() => {
    const t = window.setTimeout(() => window.oats.expandIndicator(hover), hover ? OPEN_DELAY_MS : CLOSE_DELAY_MS)
    return () => window.clearTimeout(t)
  }, [hover])
  // Hidden while hovered: it comes back closed (main narrows the window when hiding it).
  useEffect(() => {
    const onVisibility = () => document.hidden && setHover(false)
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])
  return { onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false) }
}

function useWindowHeight() {
  const [height, setHeight] = useState(window.innerHeight)
  useEffect(() => {
    const onResize = () => setHeight(window.innerHeight)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return height
}

function Bubble({ speaker, text, partial }: { speaker: Speaker; text: string; partial?: boolean }) {
  return (
    <div className={`flex ${speaker === 'me' ? 'justify-end' : ''}`}>
      <div
        className={`max-w-[85%] rounded-2xl px-3 py-1.5 text-[13px] leading-snug ${
          speaker === 'me'
            ? 'rounded-br-md bg-oats-green-100 text-oats-green-700 dark:bg-oats-green-600 dark:text-oats-green-50'
            : 'rounded-bl-md bg-fill-soft text-ink-primary'
        } ${partial ? 'opacity-60' : ''}`}
      >
        {text}
      </div>
    </div>
  )
}

/** The end of the live transcript, kept scrolled to the latest line unless scrolled up. */
function TranscriptPanel({ view }: { view: IndicatorView }) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const { lines, partials } = view
  useEffect(() => {
    const el = scrollRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [lines, partials])

  const empty = !lines.length && !partials.me && !partials.them
  return (
    <div
      ref={scrollRef}
      onScroll={(e) => {
        const el = e.currentTarget
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
      }}
      className="h-full space-y-1.5 overflow-y-auto px-3 py-3"
    >
      {empty && (
        <p className="flex h-full items-center justify-center px-6 text-center text-[13px] leading-relaxed text-ink-tertiary">
          {view.status === 'starting' && view.running
            ? 'Preparing the Whisper model. Audio is being recorded; the transcript will catch up.'
            : view.status === 'starting'
              ? 'Starting…'
              : 'Listening… start talking.'}
        </p>
      )}
      {lines.map((l) => (
        <Bubble key={l.id} speaker={l.speaker} text={l.text} />
      ))}
      {partials.them && <Bubble speaker="them" text={partials.them} partial />}
      {partials.me && <Bubble speaker="me" text={partials.me} partial />}
    </div>
  )
}

export function LiveIndicator() {
  const { view, level, layout } = useView()
  const hover = useHover()
  const windowHeight = useWindowHeight()
  const press = useRef<{ y: number; moved: boolean } | null>(null)
  const dragged = useRef(false)
  useFloatingTheme(view?.theme)
  useClickThrough()
  useTicker(!!view?.running)

  if (!view) return null
  const time = clock(view.running ? view.elapsedMs + Date.now() - view.at : view.elapsedMs)

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    press.current = { y: e.screenY, moved: false }
    window.oats.dragIndicator('start')
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const p = press.current
    if (!p || (!p.moved && Math.abs(e.screenY - p.y) < DRAG_THRESHOLD)) return
    p.moved = true
    window.oats.dragIndicator('move')
  }
  const onPointerUp = () => {
    const p = press.current
    press.current = null
    if (!p) return
    window.oats.dragIndicator('end')
    dragged.current = p.moved
  }
  // A press that moved it was a drag, not a click.
  const onClick = () => {
    if (dragged.current) dragged.current = false
    else window.oats.openIndicatorNote()
  }

  // The panel sits beside the capsule, level with it as far as the window allows.
  const panelHeight = Math.min(PANEL_MAX_HEIGHT, windowHeight - 2 * GAP)
  const panelTop = Math.max(
    GAP,
    Math.min(layout.capsuleTop + CAPSULE_HEIGHT / 2 - panelHeight / 2, windowHeight - panelHeight - GAP)
  )

  return (
    <div className="relative h-full w-full select-none">
      {layout.expanded && (
        <div
          data-hit
          {...hover}
          onClick={() => window.oats.openIndicatorNote()}
          className="absolute animate-[indicator-in_160ms_ease-out] cursor-default overflow-hidden rounded-2xl border border-hairline bg-surface-elevated shadow-[0_8px_30px_rgba(0,0,0,0.18)]"
          style={{ top: panelTop, right: CAPSULE_WIDTH + GAP, width: PANEL_WIDTH, height: panelHeight }}
        >
          <TranscriptPanel view={view} />
        </div>
      )}
      <div
        data-hit
        role="button"
        aria-label="Open note"
        {...hover}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClick={onClick}
        className="absolute right-0 flex animate-[indicator-in_200ms_ease-out] cursor-default flex-col items-center justify-center gap-1 rounded-l-2xl border border-r-0 border-hairline bg-surface-elevated shadow-[0_4px_20px_rgba(0,0,0,0.16)]"
        style={{ top: layout.capsuleTop, width: CAPSULE_WIDTH, height: CAPSULE_HEIGHT }}
      >
        {view.status === 'starting' ? (
          <GrainSpinner className="size-4 text-ink-tertiary" />
        ) : (
          <DancingBars active level={level} />
        )}
        <span className="text-[10px] text-ink-tertiary tabular-nums">{time}</span>
      </div>
    </div>
  )
}
