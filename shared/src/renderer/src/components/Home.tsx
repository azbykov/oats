import { CalendarPlus, SquarePen, Video } from 'lucide-react'
import type { CalendarEvent } from '../../../common/types'
import { timeLabel } from '../lib/format'
import { shortcut } from '../lib/platform'
import { upcomingEvents } from '../lib/upcoming'
import { useStore } from '../lib/store'
import { ChatDock } from './ChatPanel'
import { NoteList } from './NoteList'
import { Avatar, Button } from './ui'

/** The day as Granola's "Coming up" shows it: a large light numeral, the month and weekday beside it. */
function DateBadge({ date }: { date: Date }) {
  const today = date.toDateString() === new Date().toDateString()
  return (
    <div className="flex w-[150px] shrink-0 items-center gap-3 self-start pt-1 pl-1">
      <span className="font-display text-[40px] leading-10 font-light text-ink-strong">{date.getDate()}</span>
      <span className="flex flex-col gap-0.5 text-sm">
        <span className="flex items-center gap-1.5 font-medium text-ink-primary">
          {date.toLocaleDateString(undefined, { month: 'long' })}
          {today && <span className="size-1.5 rounded-full bg-fill-accent" title="Today" />}
        </span>
        <span className="text-ink-secondary">{date.toLocaleDateString(undefined, { weekday: 'short' })}</span>
      </span>
    </div>
  )
}

function EventRow({ event }: { event: CalendarEvent }) {
  const { createNoteFromEvent, navigate } = useStore.getState()
  const start = new Date(event.start)
  const end = new Date(event.end)
  const now = Date.now()
  const live = start.getTime() - 5 * 60_000 <= now && now <= end.getTime()

  const open = () => navigate({ view: 'note', id: createNoteFromEvent(event).id })

  return (
    <div
      onClick={open}
      className="group flex cursor-default items-center gap-3.5 rounded-xl py-2 pr-2 pl-2 hover:bg-fill-soft"
    >
      <span
        className={`h-9 w-[3px] shrink-0 rounded-full ${live ? 'bg-oats-grass' : 'bg-event-blue'}`}
        style={!live && event.color ? { background: event.color } : undefined}
      />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] leading-5 font-medium text-ink-primary">{event.title}</div>
        <div className="mt-[3px] text-sm text-ink-secondary tabular-nums">
          {timeLabel(event.start)} – {timeLabel(event.end)}
        </div>
      </div>
      <span className="hidden -space-x-1.5 sm:flex">
        {event.attendees.slice(0, 3).map((a) => (
          <Avatar key={a.email ?? a.name} name={a.name} />
        ))}
      </span>
      {event.url && (
        <Button
          variant="ghost"
          size="sm"
          className="opacity-0 group-hover:opacity-100"
          onClick={(e) => {
            e.stopPropagation()
            window.oats.openExternal(event.url!)
            open()
          }}
        >
          <Video size={14} /> Join
        </Button>
      )}
      {live && (
        // The one lime button on the screen, as in Juro: the meeting that is on now.
        <Button
          size="lg"
          className="bg-oats-green-200 text-oats-neutral-800 hover:bg-oats-green-300"
          onClick={open}
        >
          <span className="size-2 rounded-full bg-current" /> Take notes
        </Button>
      )}
    </div>
  )
}

function ComingUp() {
  const events = useStore((s) => s.events)
  const errors = useStore((s) => s.eventsErrors)
  const hasCalendar = useStore((s) => !!s.data!.settings.icsUrl || s.accounts.length > 0)
  const navigate = useStore((s) => s.navigate)

  const showSoloEvents = useStore((s) => s.data!.settings.showSoloEvents)
  const upcoming = upcomingEvents(events, { showSoloEvents })
  const byDay = new Map<string, CalendarEvent[]>()
  for (const e of upcoming) {
    const key = new Date(e.start).toDateString()
    byDay.set(key, [...(byDay.get(key) ?? []), e])
  }
  const days = [...byDay.entries()].slice(0, 3)

  return (
    <section className="group/coming-up mb-9">
      <h1 className="mb-3.5 font-display text-h1 font-light tracking-[-0.01em] text-ink-strong">Coming up</h1>
      <div className="rounded-[20px] border border-oats-neutral-200 bg-surface-elevated p-3 dark:border-hairline">
        {!hasCalendar && (
          <div className="flex items-center gap-3 p-2">
            <span className="flex size-10 items-center justify-center rounded-xl bg-oats-green-50 text-ink-accent dark:bg-oats-green-700">
              <CalendarPlus size={18} />
            </span>
            <div className="flex-1">
              <div className="text-[14px] font-medium text-ink-primary">Connect your calendar</div>
              <div className="text-[12px] text-ink-tertiary">See upcoming meetings and start notes in one click.</div>
            </div>
            <Button variant="outline" onClick={() => navigate({ view: 'settings', tab: 'calendar', setting: 'accounts' })}>
              Connect
            </Button>
          </div>
        )}
        {hasCalendar &&
          errors.map((error) => (
            <button
              key={error}
              type="button"
              // Feed errors are fixed at the feed's row, account ones (sign in again) at the accounts.
              onClick={() =>
                navigate({
                  view: 'settings',
                  tab: 'calendar',
                  setting: error.startsWith('Calendar feed:') ? 'calendar-feed' : 'accounts'
                })
              }
              className="block w-full cursor-default rounded-lg px-2 py-1 text-left text-[13px] text-ink-danger hover:bg-fill-soft"
            >
              {error}
            </button>
          ))}
        {hasCalendar && !errors.length && days.length === 0 && (
          <p className="p-2 text-[13px] text-ink-tertiary">No upcoming meetings this week.</p>
        )}
        {days.map(([key, list], i) => (
          <div key={key} className={`flex gap-3 px-2 py-1.5 ${i > 0 ? 'mt-1.5 border-t border-dashed border-oats-neutral-300 pt-3 dark:border-hairline' : ''}`}>
            <DateBadge date={new Date(list[0].start)} />
            <div className="min-w-0 flex-1">
              {list.map((e) => (
                <EventRow key={e.id} event={e} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

export function Home() {
  const notes = useStore((s) => s.data!.notes)
  const { navigate, createNote } = useStore.getState()
  const sorted = [...notes].sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  return (
    <div className="flex h-full flex-col">
      {/* The page's main action, a dark pill at the top right as in Granola. */}
      <header className="drag titlebar-pr flex h-[52px] shrink-0 items-center justify-end">
        <Button
          variant="primary"
          className="h-8! rounded-full! px-3.5! text-base"
          title={`New note (${shortcut('N')})`}
          onClick={() => navigate({ view: 'note', id: createNote().id })}
        >
          <SquarePen size={15} /> New note
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto pb-32">
        <div className="mx-auto w-full max-w-[760px] px-6 pt-3">
          <ComingUp />
          <NoteList notes={sorted} empty={`Your notes will show up here. Press ${shortcut('N')} to start one.`} />
        </div>
      </div>
      <ChatDock scope="all" />
    </div>
  )
}
