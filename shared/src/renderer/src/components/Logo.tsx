import { useEffect, useId, useRef, useState, type AnimationEvent, type ReactNode } from 'react'

type Motion = 'drop' | 'spin' | 'sway' | null

// Even coloured-pencil strokes filling the oval, back and forth (drawn once, from a script).
const PENCIL_FILL =
  'M35.6 12.2 L41.7 21.3 L42.1 26.6 L33.1 11.4 L31.8 11.0 L43.2 28.9 L43.0 31.8 L29.6 11.6 L28.3 11.6 L42.9 34.5 L43.1 37.4 L27.0 13.2 L26.6 13.6 L42.2 39.1 L41.6 42.0 L25.2 15.0 L23.9 17.3 L40.6 44.0 L40.3 45.4 L23.7 19.1 L23.0 20.7 L39.4 47.6 L38.6 48.9 L22.3 21.6 L22.3 24.2 L38.1 49.1 L36.7 50.3 L21.6 25.6 L21.5 29.0 L35.8 51.8 L34.7 51.9 L21.0 31.1 L20.6 33.7 L32.8 52.7 L31.3 53.2 L21.6 36.1 L21.4 39.3 L30.2 52.2 L26.7 50.2 L23.4 46.0'

let mark: ReactNode = null

/**
 * An app's own mark in place of the oat grain, handed over by its window's entry before the
 * first render (apps/rye/src/renderer/logo.tsx). It is drawn in the 64×64 box inside the
 * group that moves, which rests turned by -32°, on a rounded square of --logo-ground, and
 * should colour itself with --logo-grain. It wiggles when hovered.
 */
export function setLogoMark(own: ReactNode) {
  mark = own
}

// A seedling's leaf, from where it grows out along +x.
const LEAF = 'M0 0C2.6-3.4 7.6-3.6 10.6 0C7.6 2.6 2.6 2.4 0 0Z'

/**
 * Oats's mark, drawn flat like GrainThinking: a pen outline, green pencil strokes and the
 * groove. Hovered, a seedling grows out of its tip (styles.css, .oats-logo-sprout); it is drawn
 * upright, so it turns back the grain's -32°.
 */
const oatGrain = (
  <>
    <defs>
      <clipPath id="oats-logo-oval">
        <ellipse cx="32" cy="32" rx="11" ry="21" />
      </clipPath>
    </defs>
    <g transform="rotate(32 32 32)">
      <g className="oats-logo-sprout">
        <path className="oats-logo-stem" d="M22.2 16.3C19.6 9 22.4 0 27.4-7" pathLength={1} />
        <g transform="translate(21.9 4.5) rotate(-165) scale(.8)">
          <path className="oats-logo-leaf oats-logo-leaf-low" d={LEAF} />
        </g>
        <g transform="translate(27.4 -7) rotate(-150) scale(1.15)">
          <path className="oats-logo-leaf oats-logo-leaf-left" d={LEAF} />
        </g>
        <g transform="translate(27.4 -7) rotate(-30) scale(1.35)">
          <path className="oats-logo-leaf oats-logo-leaf-right" d={LEAF} />
        </g>
      </g>
    </g>
    <path className="oats-logo-pencil" d={PENCIL_FILL} clipPath="url(#oats-logo-oval)" />
    <ellipse className="oats-logo-line" cx="32" cy="32" rx="11" ry="21" />
    <path className="oats-logo-line oats-logo-groove" d="M32 21v22" pathLength={1} />
  </>
)

// The drop plays once per app launch, not every time the sidebar remounts (focus mode).
let dropped = false

/**
 * The oat grain with motion: it drops in on launch, spins while `busy` and sprouts when hovered
 * (an app's own mark wiggles instead). Each motion finishes at rest, so switching never jumps.
 * Animations live in styles.css (.oats-logo).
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
      // The bare grain fills more of its box than one on a square.
      viewBox={mark ? '0 0 64 64' : '10 10 44 44'}
      className={`oats-logo ${className}`}
      data-motion={motion ?? undefined}
      onAnimationEnd={onEnd}
      onAnimationIteration={onIteration}
      onMouseEnter={mark ? () => setMotion((m) => m ?? 'sway') : undefined}
      aria-hidden
    >
      {mark && <rect width="64" height="64" rx="16" style={{ fill: 'var(--logo-ground)' }} />}
      <g className="oats-logo-grain">{mark ?? oatGrain}</g>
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


// GrainStatus's shapes. Each is one stroke of eight cubics from the same start, so CSS can
// morph `d` from one to another: the grain opens at its tip and unrolls into a tick, or pinches
// in at its diagonals into a cross.
type Pt = [number, number]
type Seg = [Pt, Pt, Pt]

const TILT = (-32 * Math.PI) / 180
const turn = ([x, y]: Pt): Pt => [32 + x * Math.cos(TILT) - y * Math.sin(TILT), 32 + x * Math.sin(TILT) + y * Math.cos(TILT)]
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

/** The grain's outline (rx 11, ry 21, turned -32°) from its top tip, counterclockwise, left open there. */
function grainShape(): [Pt, Seg[]] {
  const k = (4 / 3) * Math.tan(Math.PI / 16)
  const at = (t: number): Pt => [-11 * Math.sin(t), -21 * Math.cos(t)]
  const tangent = (t: number): Pt => [-11 * Math.cos(t), 21 * Math.sin(t)]
  const segs: Seg[] = []
  for (let i = 0; i < 8; i++) {
    const [t0, t1] = [(i * Math.PI) / 4, ((i + 1) * Math.PI) / 4]
    const [a, b, da, db] = [at(t0), at(t1), tangent(t0), tangent(t1)]
    segs.push([turn([a[0] + k * da[0], a[1] + k * da[1]]), turn([b[0] - k * db[0], b[1] - k * db[1]]), turn(b)])
  }
  return [turn(at(0)), segs]
}

/** One cubic cut into n pieces of equal t. */
function split(a: Pt, b: Pt, c: Pt, d: Pt, n: number): Seg[] {
  const out: Seg[] = []
  for (let i = 0; i < n - 1; i++) {
    const t = 1 / (n - i)
    const [ab, bc, cd] = [lerp(a, b, t), lerp(b, c, t), lerp(c, d, t)]
    const [abc, bcd] = [lerp(ab, bc, t), lerp(bc, cd, t)]
    const m = lerp(abc, bcd, t)
    out.push([ab, abc, m])
    ;[a, b, c] = [m, bcd, cd]
  }
  out.push([b, c, d])
  return out
}
const line = (a: Pt, b: Pt, n: number) => split(a, lerp(a, b, 1 / 3), lerp(a, b, 2 / 3), b, n)

/** A short straight stroke down to the elbow, then a long one bowed a little, like a pen's. */
function tickShape(): [Pt, Seg[]] {
  const [s, v, t]: Pt[] = [
    [20.5, 32.5],
    [28, 40.5],
    [44, 21.5]
  ]
  return [s, [...line(s, v, 4), ...split(v, [32, 34.5], [37.5, 27], t, 4)]]
}

/** Four arms out of the middle; the grain's sides go to the tips, its diagonals to the middle. */
function crossShape(): [Pt, Seg[]] {
  const o: Pt = [32, 32]
  const [a, b, c, d]: Pt[] = [
    [23, 23],
    [41, 23],
    [41, 41],
    [23, 41]
  ]
  const tips = [a, o, d, o, c, o, b, o, a]
  return [a, tips.slice(0, 8).flatMap((p, i) => line(p, tips[i + 1], 1))]
}

const pathOf = ([start, segs]: [Pt, Seg[]]) => {
  const n = (p: Pt) => `${+p[0].toFixed(2)} ${+p[1].toFixed(2)}`
  return `path("M${n(start)}${segs.map((s) => `C${s.map(n).join(' ')}`).join('')}")`
}
const GRAIN_PATHS = { grain: pathOf(grainShape()), tick: pathOf(tickShape()), cross: pathOf(crossShape()) }

export type GrainState = 'idle' | 'working' | 'ok' | 'fail'

const GRAIN_LABELS: Record<GrainState, string> = { idle: 'Not set up', working: 'Checking', ok: 'Done', fail: 'Needs fixing' }

/** GrainThinking's pencil: graphite on paper, a little grainy. */
function PencilFilter({ id }: { id: string }) {
  return (
    <filter id={id} x="-10%" y="-10%" width="120%" height="120%">
      <feTurbulence type="fractalNoise" baseFrequency="1.2" numOctaves="1" seed="5" result="grain" />
      <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -1.6 0 0 0 1.6" result="grainAlpha" />
      <feComposite in="SourceGraphic" in2="grainAlpha" operator="in" />
    </filter>
  )
}

/**
 * A check's state as the grain: its grey outline while idle; while working it rocks gently and
 * GrainThinking's green pencil hatches it in and rubs it out again, never fading away; and when
 * the check settles the grain turns into a green tick (and pops) or a red cross (and shakes). It
 * starts as the grain on mount too, so a finished list still plays. styles.css has the motion
 * (.grain-status).
 */
export function GrainStatus({ state, className = 'size-4' }: { state: GrainState; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  // Painted as the grain first, then moved to the state, so the morph runs on mount.
  const [shown, setShown] = useState<GrainState>('idle')
  useEffect(() => {
    let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => setShown(state))))
    return () => cancelAnimationFrame(frame)
  }, [state])
  const d = shown === 'ok' ? GRAIN_PATHS.tick : shown === 'fail' ? GRAIN_PATHS.cross : GRAIN_PATHS.grain
  return (
    <svg viewBox="12 12 40 40" className={`grain-status ${className}`} data-state={shown} role="img" aria-label={GRAIN_LABELS[state]}>
      <defs>
        <clipPath id={`${id}-oval`}>
          <ellipse cx="32" cy="32" rx="11" ry="21" />
        </clipPath>
        <PencilFilter id={`${id}-pencil`} />
      </defs>
      <g className="grain-status-body">
        <g className="grain-status-pencil" transform="rotate(-32 32 32)" clipPath={`url(#${id}-oval)`}>
          <path className="grain-status-fill" d={PENCIL_FILL} pathLength={1} filter={`url(#${id}-pencil)`} />
        </g>
        <g transform="rotate(-32 32 32)">
          <path className="grain-status-groove" d="M32 21v22" />
        </g>
        <path className="grain-status-shape" style={{ d }} />
      </g>
    </svg>
  )
}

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
        <PencilFilter id={`${id}-pencil`} />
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
