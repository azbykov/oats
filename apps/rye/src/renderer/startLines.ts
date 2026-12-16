import { setStartLines } from '../../../../shared/src/renderer/src/lib/startLines'

// Rye's lines under a new chat's greeting: sessions and clients instead of calls.
export const RYE_START_LINES: readonly string[] = [
  'Every session is on this computer.',
  'What did they say last time?',
  'Themes across your sessions.',
  'Pick up where the session ended.',
  'Prepare for the next session.',
  'What has changed since we started?',
  'The words your client used.',
  'Patterns you might have missed.',
  'Notes for the next session.',
  'What came up, and when.',
  'A quiet place to look back.',
  'Listen now, write later.',
  'Every session, in their words.',
  'Goals set, and how they moved.',
  'Look back without rereading.',
  'What did we agree to try?',
  'Moments worth returning to.',
  'The thread between sessions.',
  'Less writing, more listening.',
  'What keeps coming back?',
  'Homework, and how it went.',
  'Start with a question.'
]

setStartLines(RYE_START_LINES)
