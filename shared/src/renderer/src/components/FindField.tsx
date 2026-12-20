import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { boxesOf, findRanges, paintCurrent, stepIndex, type Box } from '../lib/find'
import { shortcut } from '../lib/platform'
import { IconButton } from './ui'

/**
 * Find in the note (⌘F), as in Granola: a round magnifier that opens into a "Find" pill with
 * "2/5" and arrows. Enter or ↓ goes to the next match, Shift+Enter or ↑ to the previous one,
 * Esc closes. The matches follow the text as it changes; `focus` going up (⌘F again) puts the
 * caret back in the field.
 *
 * Every match is a rounded mark drawn in `layer`, under the text (a CSS highlight can't round its
 * corners). Each time the current match changes, the first one found or a step, its mark "beeps"
 * as in Granola: a ring flares around it and closes in (styles.css, .find-mark-current).
 */
export function FindField({
  root,
  layer,
  open,
  onOpenChange,
  focus
}: {
  /** What is searched: the note's text below the title. */
  root: RefObject<HTMLElement | null>
  /** An empty box over `root` and under its text, where the marks go. */
  layer: RefObject<HTMLElement | null>
  open: boolean
  onOpenChange: (open: boolean) => void
  focus: number
}) {
  const [query, setQuery] = useState('')
  const [ranges, setRanges] = useState<Range[]>([])
  const [index, setIndex] = useState(0)
  const [boxes, setBoxes] = useState<Box[][]>([])
  // Goes up each time the current match changes, so its mark mounts again and beeps.
  const [beep, setBeep] = useState(0)
  // Scroll to the current match only after a new query or a step, not when the text changes.
  const reveal = useRef(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    input.current?.focus()
    input.current?.select()
  }, [open, focus])

  // The matches, again whenever the note's text changes under them.
  useEffect(() => {
    const el = root.current
    if (!open || !el) {
      setRanges([])
      return
    }
    let frame = 0
    const run = () => setRanges(findRanges(el, query))
    run()
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(run)
    })
    observer.observe(el, { subtree: true, childList: true, characterData: true })
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [open, query, root])

  // Where the marks go, measured again when the matches change or the text reflows.
  useLayoutEffect(() => {
    const el = layer.current
    if (!el) return
    const measure = () => setBoxes(boxesOf(ranges, el))
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(el)
    return () => resize.disconnect()
  }, [ranges, layer])

  const current = ranges.length ? Math.min(index, ranges.length - 1) : -1

  useEffect(() => {
    paintCurrent(ranges[current])
    if (reveal.current && current >= 0) {
      reveal.current = false
      // At once, not smoothly, so the beep plays where the match ends up.
      ranges[current].startContainer.parentElement?.scrollIntoView({ block: 'center' })
      setBeep((n) => n + 1)
    }
  }, [ranges, current])

  // Nothing stays painted once the field closes or the note goes.
  useEffect(() => () => paintCurrent(undefined), [])

  const step = (by: number) => {
    if (!ranges.length) return
    reveal.current = true
    setIndex(stepIndex(current, by, ranges.length))
  }
  const close = () => {
    setQuery('')
    setIndex(0)
    paintCurrent(undefined)
    onOpenChange(false)
  }

  const marks =
    open &&
    layer.current &&
    createPortal(
      boxes.flatMap((rects, i) =>
        rects.map((b, j) => (
          <span
            key={i === current ? `current-${beep}-${j}` : `${i}-${j}`}
            className={i === current ? 'find-mark find-mark-current' : 'find-mark'}
            style={{ left: b.x, top: b.y, width: b.width, height: b.height }}
          />
        ))
      ),
      layer.current
    )

  if (!open)
    return (
      <IconButton
        label={`Find (${shortcut('F')})`}
        className="rounded-full! border border-hairline"
        onClick={() => onOpenChange(true)}
      >
        <Search size={14} />
      </IconButton>
    )

  const searched = query.trim() !== ''
  return (
    <>
      {marks}
      <div className="flex h-8 w-64 shrink-0 items-center gap-1 rounded-full border border-hairline bg-surface-elevated pr-1 pl-2.5">
        <Search size={14} className="shrink-0 text-ink-secondary" />
        <input
          ref={input}
          value={query}
          placeholder="Find"
          aria-label="Find in note"
          onChange={(e) => {
            reveal.current = true
            setIndex(0)
            setQuery(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape') {
              e.preventDefault()
              close()
            } else if (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey)) {
              e.preventDefault()
              step(-1)
            } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
              e.preventDefault()
              step(1)
            }
          }}
          className="h-6 min-w-0 flex-1 bg-transparent text-sm text-ink-primary placeholder:text-ink-tertiary focus:outline-none"
        />
        {searched && (
          <span className="shrink-0 text-[11px] whitespace-nowrap text-ink-secondary tabular-nums select-none">
            {ranges.length ? `${current + 1}/${ranges.length}` : 'No results'}
          </span>
        )}
        {searched && ranges.length > 1 && (
          <>
            <IconButton label="Previous result" size="sm" onMouseDown={(e) => e.preventDefault()} onClick={() => step(-1)}>
              <ChevronUp size={14} />
            </IconButton>
            <IconButton label="Next result" size="sm" onMouseDown={(e) => e.preventDefault()} onClick={() => step(1)}>
              <ChevronDown size={14} />
            </IconButton>
          </>
        )}
        <IconButton label="Close (Esc)" size="sm" className="rounded-full!" onClick={close}>
          <X size={13} />
        </IconButton>
      </div>
    </>
  )
}
