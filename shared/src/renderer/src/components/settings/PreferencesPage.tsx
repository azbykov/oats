import { Palette, Radar, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Settings } from '../../../../common/types'
import { isMac } from '../../lib/platform'
import { product } from '../../lib/product'
import { useStore } from '../../lib/store'
import { Button } from '../ui'
import { input } from './controls'
import { Card, GroupTitle, Row, Select, SettingsPage, Switch } from './kit'

const THEMES = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' }
] as const

export function PreferencesPage() {
  const settings = useStore((s) => s.data!.settings)
  const update = useStore((s) => s.updateSettings)
  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => update({ [k]: v } as Partial<Settings>)
  // Watching the microphone for calls needs the audio helper.
  const [helper, setHelper] = useState<boolean | null>(null)
  useEffect(() => {
    window.oats.nativeAudioAvailable().then(setHelper)
  }, [])

  return (
    <SettingsPage title="Preferences">
      <GroupTitle>General</GroupTitle>
      <Card>
        <Row
          setting="your-name"
          icon={<UserRound size={16} />}
          description="Used to attribute your action items."
        >
          <input
            className={`${input} h-8! w-52!`}
            value={settings.userName}
            onChange={(e) => set('userName')(e.target.value)}
          />
        </Row>
        <Row setting="theme" icon={<Palette size={16} />} description="Choose the interface colour scheme.">
          <Select value={settings.theme} options={THEMES} onChange={set('theme')} className="w-36" />
        </Row>
      </Card>

      <GroupTitle>Meetings</GroupTitle>
      <Card>
        <Row
          setting="detect-meetings"
          icon={<Radar size={16} />}
          description={`Offers to take notes when Zoom, Teams, ${isMac ? 'FaceTime, ' : ''}Slack or a browser call starts using the microphone${isMac ? ' (macOS 14.2+)' : ''}. When ${product.name} isn’t in front, a card appears in the top-right corner of the screen.`}
          below={
            <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-tertiary">
              <Button variant="outline" size="sm" onClick={() => window.oats.previewMeetingCard()}>
                Preview card
              </Button>
              {(settings.ignoredMeetingApps ?? []).length > 0 && (
                <>
                  <span className="ml-2">Never ask for:</span>
                  {settings.ignoredMeetingApps.map((id) => (
                    <button
                      key={id}
                      type="button"
                      title="Ask again for this app"
                      onClick={() => set('ignoredMeetingApps')(settings.ignoredMeetingApps.filter((x) => x !== id))}
                      className="cursor-default rounded-md border border-hairline px-1.5 py-0.5 text-ink-secondary hover:bg-fill-soft"
                    >
                      {id} ×
                    </button>
                  ))}
                </>
              )}
            </div>
          }
        >
          <Switch
            label="Detect meetings"
            checked={settings.detectMeetings}
            disabled={helper === false}
            onChange={set('detectMeetings')}
          />
        </Row>
      </Card>
    </SettingsPage>
  )
}
