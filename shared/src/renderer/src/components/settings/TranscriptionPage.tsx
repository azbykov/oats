import { AudioLines, Cloud, Cpu, HardDrive, Languages, Mic, ShieldCheck, Speaker, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Settings } from '../../../../common/types'
import { isMac, thisComputer } from '../../lib/platform'
import { product } from '../../lib/product'
import { useStore } from '../../lib/store'
import { MicrophoneSelect } from '../AudioSettings'
import { PermissionsList } from '../Permissions'
import { ExtLink, input, LANGUAGES, RussianEngines, select, WhisperModels } from './controls'
import { Card, GroupTitle, Row, Select, SettingsPage, Switch, useVisible } from './kit'

export function TranscriptionPage() {
  const settings = useStore((s) => s.data!.settings)
  const update = useStore((s) => s.updateSettings)
  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => update({ [k]: v } as Partial<Settings>)
  const visible = useVisible()
  const [helper, setHelper] = useState<boolean | null>(null)
  const [audioMode, setAudioMode] = useState<'tap' | 'screen' | 'loopback'>('tap')
  useEffect(() => {
    window.oats.nativeAudioAvailable().then(setHelper)
    window.oats.getSystemAudioMode().then(setAudioMode)
  }, [])

  return (
    <SettingsPage title="Transcription">
      <GroupTitle>Speech-to-text</GroupTitle>
      <Card>
        <Row
          setting="speech-to-text"
          icon={<Cloud size={16} />}
          description="Where speech is turned into text."
        >
          <Select
            value={settings.transcriptionProvider}
            options={[
              { id: 'whisper', label: `Whisper on ${thisComputer}` },
              { id: 'deepgram', label: 'Deepgram (cloud)' }
            ]}
            onChange={set('transcriptionProvider')}
            className="w-52"
          />
        </Row>
        <Row
          setting="whisper-model"
          icon={<Cpu size={16} />}
          description={
            isMac
              ? 'Runs offline on the Neural Engine; no audio leaves your Mac. large-v3 turbo is the most accurate; smaller models are faster and lighter. For meetings in Russian, GigaAM is more accurate still: pick Русский below.'
              : 'Runs offline with whisper.cpp, on the graphics card when it can; no audio leaves your PC. small keeps up live on any PC; large-v3 turbo is the most accurate but needs a fast computer. For meetings in Russian, GigaAM is more accurate still: pick Русский below.'
          }
          below={<WhisperModels selected={settings.whisperModel} onSelect={set('whisperModel')} />}
        />
        {visible('deepgram-key') && (
          <Row
            setting="deepgram-key"
            icon={<Cloud size={16} />}
            description={
              <>
                Live speech-to-text. Create a key at <ExtLink href="https://console.deepgram.com">console.deepgram.com</ExtLink>.
                Audio is streamed for transcription and never saved.
              </>
            }
            below={
              <input
                type="password"
                className={input}
                value={settings.deepgramApiKey}
                onChange={(e) => set('deepgramApiKey')(e.target.value.trim())}
              />
            }
          />
        )}
        <Row setting="language" icon={<Languages size={16} />} description="The language spoken in your meetings.">
          <Select value={settings.language} options={LANGUAGES} onChange={set('language')} />
        </Row>
        {visible('russian-engine') && (
          <Row
            setting="russian-engine"
            icon={<AudioLines size={16} />}
            description={`Which model turns Russian speech into text, offline on ${thisComputer}.`}
            below={<RussianEngines selected={settings.russianEngine} onSelect={set('russianEngine')} />}
          />
        )}
      </Card>

      <GroupTitle>Audio</GroupTitle>
      <Card>
        <Row
          setting="microphone"
          icon={<Mic size={16} />}
          description={
            isMac
              ? 'Your side of the conversation (“Me”). “Same as the call” records from the mic Zoom, Meet or Teams is using, even when plugging in a headset made another one the system default, and follows the call if it switches (macOS 14.2+). Until the call opens a mic, the system default is used.'
              : 'Your side of the conversation (“Me”). “Same as the call” uses the system default on this PC: pick the call’s microphone here if they differ.'
          }
        >
          <MicrophoneSelect className={select} />
        </Row>
        <Row
          setting="system-audio"
          icon={<Speaker size={16} />}
          description={
            audioMode === 'loopback'
              ? 'Transcribes the other people on Zoom, Meet or Teams (“Them”) without a bot joining the call, from what this PC plays on its default output device. If the call plays through a headset, make the headset the default device in Windows sound settings.'
              : audioMode === 'tap'
                ? 'Transcribes the other people on Zoom, Meet or Teams (“Them”) without a bot joining the call. Uses Core Audio Tap: only System Audio Recording permission, no screen capture. Your microphone cancels what the Mac plays, so the other side doesn’t leak into “Me” even without headphones.'
                : 'Transcribes the other people on Zoom, Meet or Teams (“Them”) without a bot joining the call. On this macOS version it needs Screen & System Audio Recording permission.'
          }
        >
          <Switch label="Capture system audio" checked={settings.captureSystemAudio} onChange={set('captureSystemAudio')} />
        </Row>
        <Row
          setting="separate-speakers"
          icon={<Users size={16} />}
          description={
            <>
              After you pause or stop, identifies who said what among the other participants (“Speaker 1”, “Speaker 2”…)
              on {isMac ? 'this Mac with FluidAudio' : 'this PC with sherpa-onnx'}.
              {helper === false &&
                (isMac ? ' Not installed: run npm run build:native.' : ' The audio helper is missing from this build.')}
            </>
          }
        >
          <Switch
            label="Separate speakers"
            checked={settings.separateSpeakers}
            disabled={helper === false || !settings.captureSystemAudio}
            onChange={set('separateSpeakers')}
          />
        </Row>
        <Row
          setting="keep-audio"
          icon={<HardDrive size={16} />}
          description={`Saves each session’s audio on ${thisComputer} until it has been transcribed and separated, then deletes it. If live transcription drops or the app quits mid-call, the transcript is rebuilt from it with local Whisper.`}
        >
          <Switch
            label="Keep audio until processed"
            checked={settings.keepAudioBackup}
            disabled={helper === false}
            onChange={set('keepAudioBackup')}
          />
        </Row>
      </Card>

      <GroupTitle>Permissions</GroupTitle>
      <Card>
        <Row
          setting="permissions"
          icon={<ShieldCheck size={16} />}
          description={`What ${product.name} needs from the system to hear the call.`}
          below={<PermissionsList kinds={settings.captureSystemAudio ? ['microphone', 'systemAudio'] : ['microphone']} />}
        />
      </Card>
    </SettingsPage>
  )
}

