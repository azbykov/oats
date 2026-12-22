import { ArrowLeft, AudioLines, CalendarDays, EyeOff, ListChecks, Mic, Plug, SlidersHorizontal, Sparkles } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { isMac } from '../lib/platform'
import { product } from '../lib/product'
import { useStore, type SettingsPage } from '../lib/store'
import { AiPage } from './settings/AiPage'
import { CalendarPage } from './settings/CalendarPage'
import { DictationPage } from './settings/DictationPage'
import { IntegrationsPage } from './settings/IntegrationsPage'
import { PreferencesPage } from './settings/PreferencesPage'
import { PrivacyPage } from './settings/PrivacyPage'
import { PAGES, pageVisible } from './settings/registry'
import { SetupPage } from './settings/SetupPage'
import { TranscriptionPage } from './settings/TranscriptionPage'

// Settings as their own place in the app, like Granola's: a menu of pages on the left in place of the
// app's sidebar, one page of cards on the right. The controls live in settings/, one file per page.

const ICONS: Record<SettingsPage, ReactNode> = {
  preferences: <SlidersHorizontal size={16} />,
  calendar: <CalendarDays size={16} />,
  transcription: <AudioLines size={16} />,
  dictation: <Mic size={16} />,
  ai: <Sparkles size={16} />,
  privacy: <EyeOff size={16} />,
  integrations: <Plug size={16} />,
  setup: <ListChecks size={16} />
}

const CONTENT: Record<SettingsPage, () => ReactNode> = {
  preferences: PreferencesPage,
  calendar: CalendarPage,
  transcription: TranscriptionPage,
  dictation: DictationPage,
  ai: AiPage,
  privacy: PrivacyPage,
  integrations: IntegrationsPage,
  setup: SetupPage
}

/** The page a settings route shows: the one asked for if this app has it, else the first. */
function currentPage(tab: SettingsPage | undefined): SettingsPage {
  return tab && pageVisible(tab) ? tab : 'preferences'
}

export function SettingsNav() {
  const route = useStore((s) => s.route)
  const { navigate, back } = useStore.getState()
  const page = route.view === 'settings' ? currentPage(route.tab) : null
  return (
    <aside className="flex w-60 shrink-0 flex-col">
      <div className={`drag h-[52px] shrink-0 ${isMac ? 'pl-[92px]' : ''}`} />
      <div className="flex flex-col gap-px px-2">
        <button
          type="button"
          onClick={back}
          className="mb-3 flex h-7 w-full cursor-default items-center gap-1.5 rounded-lg pl-1.5 text-sm text-ink-secondary hover:bg-fill-soft hover:text-ink-primary"
        >
          <ArrowLeft size={16} className="shrink-0" />
          Back to {product.name}
        </button>
        <h3 className="mb-1 px-2 text-xs font-medium text-ink-tertiary">Settings</h3>
        {PAGES.filter((p) => pageVisible(p.id)).map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => navigate({ view: 'settings', tab: p.id })}
            className={`flex h-7 w-full cursor-default items-center gap-1.5 truncate rounded-lg pl-1.5 text-sm ${
              page === p.id
                ? 'bg-fill-soft-hover text-ink-strong'
                : 'text-ink-secondary hover:bg-fill-soft hover:text-ink-primary'
            }`}
          >
            <span className="shrink-0 text-ink-secondary">{ICONS[p.id]}</span>
            {p.label}
          </button>
        ))}
      </div>
      <div className="mt-auto px-4 pb-3 select-text text-[11px] text-ink-tertiary tabular-nums">
        {product.name} {__APP_VERSION__}
        {import.meta.env.DEV && ' · dev'}
      </div>
    </aside>
  )
}

// Where each page was scrolled to, so coming back to a page lands where it was left.
const scrolled = new Map<string, number>()

export function SettingsView() {
  const route = useStore((s) => s.route)
  const tab = route.view === 'settings' ? route.tab : undefined
  const target = route.view === 'settings' ? route.setting : undefined
  const sub = route.view === 'settings' ? route.sub : undefined
  const page = currentPage(tab)
  // A page inside a page (Dictation → History) keeps its own place.
  const place = sub ? `${page}/${sub}` : page
  const Content = CONTENT[page]
  const scroller = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    el.scrollTop = target ? 0 : (scrolled.get(place) ?? 0)
    const save = () => scrolled.set(place, el.scrollTop)
    el.addEventListener('scroll', save, { passive: true })
    return () => el.removeEventListener('scroll', save)
  }, [place, target])

  // A link to one setting: scroll its row to the middle, mark it, and focus the row itself — not its
  // control, which the Enter that chose the setting in ⌘K could otherwise switch.
  // Rows that load something first (accounts, models) may appear a moment later, so wait for them.
  useEffect(() => {
    const el = scroller.current
    if (!target || !el) return
    const reveal = () => {
      const row = el.querySelector<HTMLElement>(`[data-setting-id="${CSS.escape(target)}"]`)
      if (!row) return false
      row.scrollIntoView({ block: 'center' })
      row.removeAttribute('data-settings-target')
      void row.offsetWidth // restarts the glow when the same row is linked to again
      row.setAttribute('data-settings-target', '')
      row.tabIndex = -1
      row.focus({ preventScroll: true })
      return true
    }
    if (reveal()) return
    const observer = new MutationObserver(() => reveal() && observer.disconnect())
    observer.observe(el, { childList: true, subtree: true })
    const giveUp = window.setTimeout(() => observer.disconnect(), 3000)
    return () => {
      observer.disconnect()
      window.clearTimeout(giveUp)
    }
  }, [route, target])

  return (
    <div className="flex h-full flex-col">
      <div className="drag h-[52px] shrink-0" />
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        <Content key={page} />
      </div>
    </div>
  )
}
