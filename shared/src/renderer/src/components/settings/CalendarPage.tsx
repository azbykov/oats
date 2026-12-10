import { CalendarDays, Rss } from 'lucide-react'
import { useState } from 'react'
import { thisComputer } from '../../lib/platform'
import { product } from '../../lib/product'
import { useStore } from '../../lib/store'
import { AccountsSettings } from '../Accounts'
import { Button } from '../ui'
import { input } from './controls'
import { Card, GroupTitle, Row, SettingsPage } from './kit'

export function CalendarPage() {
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
    <SettingsPage title="Calendar" description="Upcoming meetings on Home come from these calendars.">
      <GroupTitle>Accounts</GroupTitle>
      <Card>
        <Row
          setting="accounts"
          icon={<CalendarDays size={16} />}
          description={`Sign in with Google or Yandex to see their calendars in Coming up. ${product.name} only reads calendars; sign-in tokens are encrypted on ${thisComputer}.`}
          below={<AccountsSettings />}
        />
      </Card>

      <GroupTitle>Other calendars</GroupTitle>
      <Card>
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
      </Card>
    </SettingsPage>
  )
}
