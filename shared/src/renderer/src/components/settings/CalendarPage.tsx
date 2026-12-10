import { AppWindowMac, CalendarDays, Rss, UserX } from 'lucide-react'
import { useState } from 'react'
import type { Settings } from '../../../../common/types'
import { thisComputer } from '../../lib/platform'
import { product } from '../../lib/product'
import { useStore } from '../../lib/store'
import { AccountsSettings } from '../Accounts'
import { Button } from '../ui'
import { input } from './controls'
import { Card, GroupTitle, Row, SettingsPage, Switch, useVisible } from './kit'

export function CalendarPage() {
  const settings = useStore((s) => s.data!.settings)
  const update = useStore((s) => s.updateSettings)
  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => update({ [k]: v } as Partial<Settings>)
  const visible = useVisible()

  return (
    <SettingsPage title="Calendar" description="Upcoming meetings on Home come from these calendars.">
      <GroupTitle>Display</GroupTitle>
      <Card>
        <Row
          setting="menu-bar-meeting"
          icon={<AppWindowMac size={16} />}
          description="Your next meeting and the time until it starts, in the macOS menu bar."
        >
          <Switch label="Show upcoming meetings in menu bar" checked={settings.menuBarMeeting} onChange={set('menuBarMeeting')} />
        </Row>
        <Row
          setting="solo-events"
          icon={<UserX size={16} />}
          description="Coming up also lists events with nobody invited and no video link, like focus time or reminders."
        >
          <Switch label="Show events with no participants" checked={settings.showSoloEvents} onChange={set('showSoloEvents')} />
        </Row>
      </Card>

      <GroupTitle>Accounts</GroupTitle>
      <Card>
        <Row
          setting="accounts"
          icon={<CalendarDays size={16} />}
          description={`Sign in with Google or Yandex to see their calendars in Coming up. ${product.name} only reads calendars; sign-in tokens are encrypted on ${thisComputer}.`}
          below={<AccountsSettings />}
        />
      </Card>

      {visible('visible-calendars') && <VisibleCalendars />}

      <GroupTitle>Other calendars</GroupTitle>
      <Card>
        <CalendarFeed />
      </Card>
    </SettingsPage>
  )
}

/** Every calendar of every connected account, each with its colour and a switch. */
function VisibleCalendars() {
  const accounts = useStore((s) => s.accounts)
  const calendars = accounts.flatMap((a) => a.calendars.map((c) => ({ account: a, calendar: c })))
  if (!calendars.length) return null
  const changed = calendars.some(({ calendar }) => calendar.chosen && !calendar.enabled)
  return (
    <>
      <GroupTitle
        action={
          changed && (
            <button
              type="button"
              onClick={() => window.oats.resetCalendars()}
              className="cursor-default text-sm text-ink-accent hover:underline"
            >
              Reset
            </button>
          )
        }
      >
        Visible calendars
      </GroupTitle>
      <Card>
        <div data-setting-id="visible-calendars" className="outline-none">
          {calendars.map(({ account, calendar }) => (
            <Row
              key={`${account.id}:${calendar.id}`}
              marker={
                <span
                  className="size-3 rounded-[4px] bg-event-blue"
                  style={calendar.color ? { background: calendar.color } : undefined}
                />
              }
              title={calendar.name}
              description={accounts.length > 1 ? account.email : undefined}
            >
              <Switch
                label={`Show ${calendar.name}`}
                checked={calendar.enabled}
                onChange={(on) => window.oats.setCalendarEnabled(account.id, calendar.id, on)}
              />
            </Row>
          ))}
          <div className="relative px-4 py-2.5 text-xs text-ink-secondary">
            <div className="settings-divider pointer-events-none absolute inset-x-4 top-0" />
            Don’t see the calendar you want?{' '}
            <button
              type="button"
              onClick={() => useStore.getState().navigate({ view: 'settings', tab: 'calendar', setting: 'calendar-feed' })}
              className="cursor-default underline underline-offset-2 hover:text-ink-accent"
            >
              Add it as a calendar feed
            </button>
          </div>
        </div>
      </Card>
    </>
  )
}

function CalendarFeed() {
  const icsUrl = useStore((s) => s.data!.settings.icsUrl)
  const update = useStore((s) => s.updateSettings)
  const [status, setStatus] = useState<string | null>(null)

  const test = async () => {
    setStatus('Checking…')
    try {
      const { events, errors } = await window.oats.getCalendarEvents()
      useStore.getState().setEvents(events, errors)
      const feedError = errors.find((e) => e.startsWith('Calendar feed: '))
      setStatus(feedError ?? `Connected — ${events.length} events in the next week.`)
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <Row
      setting="calendar-feed"
      icon={<Rss size={16} />}
      description="For calendars not on a connected account. Paste a private iCal link. Google Calendar: Settings → your calendar → “Secret address in iCal format”. Outlook: Settings → Calendar → Shared calendars → Publish."
      below={
        <div className="flex flex-col gap-1.5">
          <div className="flex gap-2">
            <input
              className={input}
              placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
              value={icsUrl}
              onChange={(e) => {
                update({ icsUrl: e.target.value.trim() })
                setStatus(null)
              }}
            />
            <Button variant="outline" className="h-9" disabled={!icsUrl} onClick={test}>
              Test
            </Button>
          </div>
          {status && <div className="text-[12px] text-ink-secondary">{status}</div>}
        </div>
      }
    />
  )
}
