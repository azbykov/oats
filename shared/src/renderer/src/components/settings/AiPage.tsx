import { Bot, KeyRound, Search, Sparkles, Terminal } from 'lucide-react'
import type { Settings } from '../../../../common/types'
import { thisComputer } from '../../lib/platform'
import { useStore } from '../../lib/store'
import { CliStatusLine, CodexModelSelect, ExtLink, input, MODELS, OpenAIModelInput, SemanticSearchModel } from './controls'
import { Card, GroupTitle, Row, Select, SettingsPage } from './kit'

const PROVIDERS = [
  { id: 'anthropic', label: 'Claude API' },
  { id: 'openai', label: 'OpenAI API' },
  { id: 'claude-cli', label: 'Claude subscription' },
  { id: 'codex-cli', label: 'ChatGPT subscription' }
] as const

export function AiPage() {
  const settings = useStore((s) => s.data!.settings)
  const update = useStore((s) => s.updateSettings)
  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => update({ [k]: v } as Partial<Settings>)
  const key = (value: string, placeholder: string, onChange: (v: string) => void) => (
    <input
      type="password"
      className={input}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value.trim())}
    />
  )

  return (
    <SettingsPage title="AI">
      <GroupTitle>Model</GroupTitle>
      <Card>
        <Row
          setting="ai-provider"
          icon={<Sparkles size={16} />}
          description={`Used to enhance notes and answer questions. API keys are stored locally on ${thisComputer}; a subscription runs through its own app installed here.`}
        >
          <Select value={settings.aiProvider} options={PROVIDERS} onChange={set('aiProvider')} />
        </Row>
        <Row
          setting="anthropic-key"
          icon={<KeyRound size={16} />}
          description={
            <>
              Get one at <ExtLink href="https://console.anthropic.com/settings/keys">console.anthropic.com</ExtLink>.
            </>
          }
          below={key(settings.anthropicApiKey, 'sk-ant-…', set('anthropicApiKey'))}
        />
        <Row
          setting="claude-code"
          icon={<Terminal size={16} />}
          description={
            <>
              Uses your Claude Pro or Max plan through the Claude Code app, so requests count toward its usage limits.
              Install it from <ExtLink href="https://claude.com/claude-code">claude.com/claude-code</ExtLink>, then run{' '}
              <code>claude</code> in Terminal and log in.
            </>
          }
          below={<CliStatusLine kind="claude" />}
        />
        <Row setting="model" icon={<Bot size={16} />}>
          <Select value={settings.model} options={MODELS} onChange={set('model')} />
        </Row>
        <Row
          setting="openai-key"
          icon={<KeyRound size={16} />}
          description={
            <>
              Get one at <ExtLink href="https://platform.openai.com/api-keys">platform.openai.com</ExtLink>.
            </>
          }
          below={key(settings.openaiApiKey, 'sk-…', set('openaiApiKey'))}
        />
        <Row
          setting="openai-model"
          icon={<Bot size={16} />}
          description="Suggestions come from the models available to your key; any model id can be typed."
          below={<OpenAIModelInput apiKey={settings.openaiApiKey} value={settings.openaiModel} onChange={set('openaiModel')} />}
        />
        <Row
          setting="codex"
          icon={<Terminal size={16} />}
          description={
            <>
              Uses your ChatGPT plan through the Codex CLI, so requests count toward its usage limits. Install it with{' '}
              <code>npm i -g @openai/codex</code>, then run <code>codex login</code> in Terminal. Notes appear all at once
              instead of streaming in.
            </>
          }
          below={<CliStatusLine kind="codex" />}
        />
        {settings.aiProvider === 'codex-cli' && <CodexModelSelect value={settings.codexModel} onChange={set('codexModel')} />}
      </Card>

      <GroupTitle>Search</GroupTitle>
      <Card>
        <Row
          setting="semantic-search"
          icon={<Search size={16} />}
          description={`Finds meetings by meaning, across Russian and English, for chat and ⌘K. A small model (multilingual-e5-small) runs on ${thisComputer}; notes are indexed a minute after they stop changing, never during a call.`}
          below={<SemanticSearchModel />}
        />
      </Card>
    </SettingsPage>
  )
}
