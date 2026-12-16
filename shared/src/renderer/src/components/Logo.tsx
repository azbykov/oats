import { useEffect, useId, useRef, useState, type AnimationEvent, type ReactNode } from 'react'

type Motion = 'drop' | 'spin' | 'sway' | null

/** Oats's mark: the oat grain with its groove, drawn in --logo-grain over --logo-ground. */
const oatGrain = (
  <>
    <ellipse cx="32" cy="32" rx="11" ry="21" style={{ fill: 'var(--logo-grain)' }} />
    <path
      className="oats-logo-groove"
      d="M32 15v34"
      style={{ stroke: 'var(--logo-ground)' }}
      strokeWidth="2.6"
      strokeLinecap="round"
      opacity=".55"
    />
  </>
)

let mark: ReactNode = oatGrain

/**
 * An app's own mark in place of the oat grain, handed over by its window's entry before the
 * first render (apps/rye/src/renderer/logo.tsx). It is drawn in the 64×64 box inside the
 * group that moves, which rests turned by -32°, and should colour itself with --logo-grain.
 */
export function setLogoMark(own: ReactNode) {
  mark = own
}

// The drop plays once per app launch, not every time the sidebar remounts (focus mode).
let dropped = false

/**
 * The oat grain (assets/logo.svg) with motion: it drops in on launch, spins while `busy`
 * and wiggles when hovered. Each motion finishes at rest, so switching never jumps.
 * Animations live in styles.css (.oats-logo); its colours are --logo-ground and --logo-grain there,
 * which an app's own theme may change.
 */
export function Logo({ busy = false, className = '' }: { busy?: boolean; className?: string }) {
  const [motion, setMotion] = useState<Motion>(() => (dropped ? null : 'drop'))
  const busyRef = useRef(busy)
  busyRef.current = busy

  useEffect(() => {
    dropped = true
  }, [])
  useEffect(() => {
    if (busy) setMotion((m) => m ?? 'spin')
  }, [busy])

  const onEnd = (e: AnimationEvent) => {
    if (e.animationName === 'oats-logo-drop' || e.animationName === 'oats-logo-sway')
      setMotion(busyRef.current ? 'spin' : null)
  }
  // A spin turn ends where it started, so stop on a turn boundary once the work is done.
  const onIteration = (e: AnimationEvent) => {
    if (e.animationName === 'oats-logo-spin' && !busyRef.current) setMotion(null)
  }

  return (
    <svg
      viewBox="0 0 64 64"
      className={`oats-logo ${className}`}
      data-motion={motion ?? undefined}
      onAnimationEnd={onEnd}
      onAnimationIteration={onIteration}
      onMouseEnter={() => setMotion((m) => m ?? 'sway')}
      aria-hidden
    >
      <rect width="64" height="64" rx="16" style={{ fill: 'var(--logo-ground)' }} />
      <g className="oats-logo-grain">{mark}</g>
    </svg>
  )
}

/** Loading indicator: the grain's outline in currentColor, with a stroke running around it. */
export function GrainSpinner({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="12 12 40 40" className={`grain-spinner ${className}`} role="status" aria-label="Loading">
      <g transform="rotate(-32 32 32)" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
        <ellipse cx="32" cy="32" rx="11" ry="21" opacity=".25" />
        <ellipse className="grain-spinner-chase" cx="32" cy="32" rx="11" ry="21" pathLength="100" />
        <path d="M32 21v22" opacity=".5" />
      </g>
    </svg>
  )
}

// Even coloured-pencil strokes filling the oval, back and forth (drawn once, from a script).
const PENCIL_FILL =
  'M35.6 12.2 L41.7 21.3 L42.1 26.6 L33.1 11.4 L31.8 11.0 L43.2 28.9 L43.0 31.8 L29.6 11.6 L28.3 11.6 L42.9 34.5 L43.1 37.4 L27.0 13.2 L26.6 13.6 L42.2 39.1 L41.6 42.0 L25.2 15.0 L23.9 17.3 L40.6 44.0 L40.3 45.4 L23.7 19.1 L23.0 20.7 L39.4 47.6 L38.6 48.9 L22.3 21.6 L22.3 24.2 L38.1 49.1 L36.7 50.3 L21.6 25.6 L21.5 29.0 L35.8 51.8 L34.7 51.9 L21.0 31.1 L20.6 33.7 L32.8 52.7 L31.3 53.2 L21.6 36.1 L21.4 39.3 L30.2 52.2 L26.7 50.2 L23.4 46.0'

/**
 * The grain while the assistant thinks, drawn flat by hand: a fine pen goes round the oval, a
 * green pencil fills it in with even strokes, the pen adds the groove, and it all fades to start
 * again. The pencil is a little grainy, like graphite on paper. One loop is 3.4s; styles.css
 * has it (.grain-thinking). Rye's sage comes through its greens.
 */
export function GrainThinking({ className = 'size-4' }: { className?: string }) {
  // useId gives characters a url(#…) reference may not take.
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  return (
    <svg viewBox="12 12 40 40" className={`grain-thinking ${className}`} role="status" aria-label="Thinking">
      <defs>
        <clipPath id={`${id}-oval`}>
          <ellipse cx="32" cy="32" rx="11" ry="21" />
        </clipPath>
        <filter id={`${id}-pencil`} x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="1.2" numOctaves="1" seed="5" result="grain" />
          <feColorMatrix
            in="grain"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -1.6 0 0 0 1.6"
            result="grainAlpha"
          />
          <feComposite in="SourceGraphic" in2="grainAlpha" operator="in" />
        </filter>
      </defs>
      <g className="grain-thinking-all" transform="rotate(-32 32 32)">
        <g clipPath={`url(#${id}-oval)`}>
          <path className="grain-thinking-fill" d={PENCIL_FILL} pathLength={1} filter={`url(#${id}-pencil)`} />
        </g>
        <ellipse className="grain-thinking-line" cx="32" cy="32" rx="11" ry="21" pathLength={1} />
        <path className="grain-thinking-groove" d="M32 21v22" pathLength={1} />
      </g>
    </svg>
  )
}
