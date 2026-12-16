import { useEffect } from 'react'
import { ChatsView, ChatView } from './components/ChatsView'
import { FolderView } from './components/FolderView'
import { MeetingBanner, useAutoStop, useMeetingDetection } from './components/MeetingBanner'
import { Home } from './components/Home'
import { NoteView } from './components/NoteView'
import { SearchDialog } from './components/SearchDialog'
import { SettingsNav, SettingsView } from './components/SettingsView'
import { SetupWizard, useFirstRun } from './components/Setup'
import { Sidebar } from './components/Sidebar'
import { TemplatesView } from './components/TemplatesView'
import { useLiveIndicator } from './lib/indicator'
import { recoverLeftovers } from './lib/postprocess'
import { useSetupMonitor } from './lib/setup'
import { isMac } from './lib/platform'
import { useStore } from './lib/store'
import { menuBarText } from './lib/upcoming'

function useTheme() {
  const theme = useStore((s) => s.data?.settings.theme ?? 'system')
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () =>
      document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && media.matches))
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])
}

function useAccounts() {
  useEffect(() => window.oats.onAccountsChanged(useStore.getState().setAccounts), [])
  useEffect(() => window.oats.onIntegrationsChanged(useStore.getState().setIntegrations), [])
}

function useCalendar() {
  const icsUrl = useStore((s) => s.data?.settings.icsUrl)
  // Refetch when an account or calendar is switched on or off, not on every account change.
  const sources = useStore((s) =>
    s.accounts.map((a) => `${a.id}:${a.calendars.filter((c) => c.enabled).map((c) => c.id)}`).join('|')
  )
  const setEvents = useStore((s) => s.setEvents)
  useEffect(() => {
    if (!icsUrl && !sources) {
      setEvents([])
      return
    }
    const refresh = () =>
      window.oats
        .getCalendarEvents()
        .then(({ events, errors }) => setEvents(events, errors))
        .catch((err: Error) => setEvents([], [err.message]))
    refresh()
    const timer = window.setInterval(refresh, 5 * 60_000)
    return () => window.clearInterval(timer)
  }, [icsUrl, sources, setEvents])
}

/** The next meeting in the macOS menu bar, kept up to date every half a minute. */
function useMenuBarMeeting() {
  const events = useStore((s) => s.events)
  const on = useStore((s) => !!s.data?.settings.menuBarMeeting && isMac)
  const showSoloEvents = useStore((s) => !!s.data?.settings.showSoloEvents)
  useEffect(() => {
    if (!on) {
      window.oats.setMenuBarMeeting(null)
      return
    }
    let last: string | null | undefined
    const tick = () => {
      const text = menuBarText(events, { showSoloEvents })
      if (text !== last) window.oats.setMenuBarMeeting((last = text))
    }
    tick()
    const timer = window.setInterval(tick, 30_000)
    return () => window.clearInterval(timer)
  }, [on, events, showSoloEvents])
}

function useMenuShortcuts() {
  useEffect(() => {
    const { createNote, navigate, setSearchOpen } = useStore.getState()
    const offs = [
      window.oats.onMenu('new-note', () => navigate({ view: 'note', id: createNote().id })),
      window.oats.onMenu('search', () => setSearchOpen(true)),
      window.oats.onMenu('settings', () => navigate({ view: 'settings' })),
      window.oats.onMenu('home', () => navigate({ view: 'home' })),
      window.oats.onMenu('focus', () => {
        const { focusMode, setFocusMode } = useStore.getState()
        setFocusMode(!focusMode)
      })
    ]
    return () => offs.forEach((off) => off())
  }, [])
}

export default function App() {
  const loaded = useStore((s) => !!s.data)
  const route = useStore((s) => s.route)
  const load = useStore((s) => s.load)
  const focus = useStore((s) => s.focusMode && s.route.view === 'note')

  useEffect(() => {
    // Recordings left by a crash or quit mid-call are re-transcribed once data is loaded.
    load().then(() => recoverLeftovers())
  }, [load])
  useTheme()
  useAccounts()
  useCalendar()
  useMenuShortcuts()
  useMenuBarMeeting()
  useMeetingDetection()
  useAutoStop()
  useLiveIndicator()

  useEffect(() => {
    if (!focus) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && useStore.getState().setFocusMode(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [focus])

  if (!loaded) return <div className="drag h-full" />
  return <Loaded focus={focus} route={route} />
}

/** Hooks that need the loaded data (settings) live below the loading gate. */
function Loaded({ focus, route }: { focus: boolean; route: ReturnType<typeof useStore.getState>['route'] }) {
  useSetupMonitor()
  useFirstRun()

  return (
    <div className="flex h-full">
      {!focus && (route.view === 'settings' ? <SettingsNav /> : <Sidebar />)}
      <main className={`relative my-2 mr-2 ${focus ? 'ml-2' : ''} flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-hairline bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.04)]`}>
        <MeetingBanner />
        {route.view === 'home' && <Home />}
        {route.view === 'note' && <NoteView key={route.id} id={route.id} />}
        {route.view === 'folder' && <FolderView key={route.id} id={route.id} />}
        {route.view === 'templates' && <TemplatesView />}
        {route.view === 'chats' && <ChatsView noteId={route.noteId} folderId={route.folderId} />}
        {route.view === 'chat' && <ChatView key={route.id ?? 'new'} id={route.id} />}
        {route.view === 'settings' && <SettingsView />}
      </main>
      <SearchDialog />
      <SetupWizard />
    </div>
  )
}
