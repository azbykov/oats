import type { Product } from '../../../shared/src/common/product'
import type { Recipe, Template } from '../../../shared/src/common/types'

// Rye: an AI notepad for therapists. Everything that makes the shared code Rye is here and
// in prompts.ts; the build's side of it (app id, icons, permission texts) is in
// electron-builder.yml.
//
// The templates and recipes below are still copies of apps/oats/src/product.ts, to be
// replaced as Rye gets its own. What Rye must not do is already its own: see `settings`
// and `features` at the end, and policy.test.ts, which holds them in place.

const templates: Template[] = [
  {
    id: 'auto',
    title: 'Auto',
    description: 'Picks a structure that fits the conversation',
    builtIn: true,
    sections: []
  },
  {
    id: 'full-recap',
    title: 'Full recap',
    description: 'Every topic in the order it came up, nothing left out',
    builtIn: true,
    sections: [],
    instructions:
      'Recap the whole conversation in chronological order, leaving nothing out — including small talk, side conversations and personal remarks. ' +
      'Start a new "### " section each time the topic changes, with a short heading describing that topic. ' +
      'Under each, list in short bullets what was said and by whom. End with "### Next steps" if any action items came up.'
  },
  {
    id: 'one-on-one',
    title: '1 on 1',
    description: 'Updates, blockers, feedback and next steps',
    builtIn: true,
    sections: [
      { heading: 'Updates', instructions: 'What each person shared since the last 1:1.' },
      { heading: 'Blockers & concerns', instructions: 'Problems raised and any help requested.' },
      { heading: 'Feedback', instructions: 'Feedback given in either direction.' },
      { heading: 'Next steps', instructions: 'Action items with owners.' }
    ]
  },
  {
    id: 'standup',
    title: 'Stand-up',
    description: 'Yesterday, today, blockers per person',
    builtIn: true,
    sections: [
      { heading: 'Progress', instructions: 'Per person: what they finished.' },
      { heading: 'Plans', instructions: 'Per person: what they are working on next.' },
      { heading: 'Blockers', instructions: 'Anything blocking the team.' }
    ]
  },
  {
    id: 'customer-discovery',
    title: 'Customer discovery',
    description: 'Context, pains, current solution, buying signals',
    builtIn: true,
    sections: [
      { heading: 'About them', instructions: 'Company, role, team, context.' },
      { heading: 'Pain points', instructions: 'Problems in their own words, with quotes where useful.' },
      { heading: 'Current solution', instructions: 'Tools and workarounds they use today.' },
      { heading: 'Buying signals & objections', instructions: 'Budget, timeline, decision makers, concerns.' },
      { heading: 'Next steps', instructions: 'Agreed follow-ups.' }
    ]
  },
  {
    id: 'interview',
    title: 'Candidate interview',
    description: 'Background, strengths, concerns, recommendation',
    builtIn: true,
    sections: [
      { heading: 'Background', instructions: 'Experience and relevant history.' },
      { heading: 'Strengths', instructions: 'Evidence-backed strengths.' },
      { heading: 'Concerns', instructions: 'Gaps or red flags.' },
      { heading: 'Questions they asked', instructions: 'Candidate questions.' },
      { heading: 'Overall impression', instructions: 'Summary without a hire decision unless stated.' }
    ]
  },
  {
    id: 'team-meeting',
    title: 'Team meeting',
    description: 'Topics, decisions and action items',
    builtIn: true,
    sections: [
      { heading: 'Topics discussed', instructions: 'One sub-section per topic.' },
      { heading: 'Decisions', instructions: 'What was decided.' },
      { heading: 'Action items', instructions: 'Owner — task — due date if mentioned.' }
    ]
  }
]

const recipes: Recipe[] = [
  {
    id: 'action-items',
    slug: 'action-items',
    title: 'List my action items',
    prompt: 'List the action items that are mine, then everyone else\'s, grouped by owner.',
    acrossPrompt:
      'List my open action items from these meetings, then everyone else\'s, grouped by owner, with the meeting each one came from.',
    builtIn: true
  },
  {
    id: 'follow-up',
    slug: 'follow-up-email',
    title: 'Write follow-up email',
    prompt: 'Draft a concise follow-up email to the attendees summarizing decisions and next steps.',
    acrossPrompt:
      'Draft a concise follow-up email for the latest of these meetings, summarizing decisions and next steps.',
    builtIn: true
  },
  {
    id: 'tldr',
    slug: 'tldr',
    title: 'TL;DR',
    prompt: 'Give me a 3-bullet TL;DR of this meeting.',
    acrossPrompt:
      'Give me a TL;DR of these meetings: up to 3 bullets each, newest first.',
    builtIn: true
  },
  {
    id: 'missed',
    slug: 'what-did-i-miss',
    title: 'What did I miss?',
    prompt: 'I joined late or zoned out. What happened in the last part of the conversation?',
    acrossPrompt:
      'What happened in these meetings that I should know about? Start with decisions and anything waiting on me.',
    builtIn: true
  },
  {
    id: 'coach',
    slug: 'coach-me',
    title: 'Coach me',
    prompt: 'Based on how I spoke in this meeting, give me candid, specific coaching on what I could do better.',
    acrossPrompt:
      'Based on how I spoke across these meetings, give me candid, specific coaching: patterns that repeat, not one-offs.',
    builtIn: true
  }
]

export const product: Product = {
  name: 'Rye',
  protocol: 'rye',
  // Shared with Oats on purpose: the models are the same files and hold nothing personal,
  // so a computer with both apps downloads them once.
  modelsFolder: 'Oats',
  // A session's audio is health data and lies unencrypted while it is on disk, so no more
  // of it is kept than the work needs: the other side's channel while speakers are being
  // separated, and nothing for rebuilding a transcript that failed live.
  // Folder suggestions read who was at a session; a therapist turns them on by choice (docs/agent/folders.md).
  settings: { keepAudioBackup: false, suggestFolders: false },
  // Audio whose transcript couldn't be rebuilt gets three days of retries (a weekend without
  // the model downloaded), then goes: a lost transcript is the smaller harm.
  audioRetentionDays: 3,
  templates,
  recipes,
  // Nothing a client said leaves the computer on its own: no audio to a transcription
  // service, no notes to Notion. The window's entry doesn't import the code that streams
  // audio either (renderer/install.ts), and its page may connect to nothing (index.html).
  features: { notion: false, cloudTranscription: false, hidesNames: true },
  strings: { liveIndicator: 'Live session indicator' },
  notion: { databaseTitle: 'Rye Notes', idProperty: 'Rye ID' }
}
