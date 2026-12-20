import { AudioLines, FolderInput, Palette, Power, Radar, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { LoginItem, Settings } from '../../../../common/types'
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
        <OpenAtLogin />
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
        <Row
          setting="live-indicator"
          icon={<AudioLines size={16} />}
          description={`While a note is being transcribed and ${product.name} isn’t in front, a small capsule at the right edge of the screen shows the sound level and the time. Click it to open the note, hover to read the live transcript, drag it up or down.`}
          below={
            <div>
              <Button variant="outline" size="sm" onClick={() => window.oats.previewLiveIndicator()}>
                Preview
              </Button>
            </div>
          }
        >
          <Switch label={product.strings.liveIndicator} checked={settings.liveIndicator} onChange={set('liveIndicator')} />
        </Row>
      </Card>

      <GroupTitle>Notes</GroupTitle>
      <Card>
        <Row
          setting="suggest-folders"
          icon={<FolderInput size={16} />}
          description="A note in no folder suggests one from your past notes: another meeting of the same series, the same meeting title or the same people. Recurring meetings with three notes and no folder get one offered. Everything is worked out on this computer."
        >
          <Switch label="Suggest folders" checked={settings.suggestFolders} onChange={set('suggestFolders')} />
        </Row>
      </Card>
    </SettingsPage>
  )
}

/** Kept by the system (Login Items on a Mac, Startup apps on Windows), so it is read from there each time. */
function OpenAtLogin() {
  const [item, setItem] = useState<LoginItem | null>(null)
  useEffect(() => {
    const read = () => window.oats.getLoginItem().then(setItem)
    read()
    // Back from System Settings, where it may have been turned off or allowed.
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [])
  if (!item) return null
  return (
    <Row
      setting="open-at-login"
      icon={<Power size={16} />}
      description={
        !item.available ? (
          `Available in the installed app, not in a dev run.`
        ) : item.needsApproval ? (
          <>
            Waiting to be allowed in System Settings → General → Login Items.{' '}
            <a href="#" onClick={(e) => (e.preventDefault(), window.oats.openLoginItemSettings())}>
              Open Login Items
            </a>
          </>
        ) : (
          `${product.name} will open automatically when you log in.`
        )
      }
    >
      <Switch
        label={`Open ${product.name} when you log in`}
        checked={item.open}
        disabled={!item.available}
        onChange={(open) => window.oats.setLoginItem(open).then(setItem)}
      />
    </Row>
  )
}
