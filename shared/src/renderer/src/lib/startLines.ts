// The grey second line of a new chat's greeting ("Ask anything." / "<line>"): a new one
// each time the screen opens, never the same twice in a row. Rye sets its own (apps/rye).
// Keep them short, one line at 44px in the 760px column: at most 36 characters.

export const OATS_START_LINES: readonly string[] = [
  'Every meeting is on this computer.',
  'Your meetings remember for you.',
  'Who said what, and when.',
  'Decisions, owners, next steps.',
  'What did we agree on Tuesday?',
  'Find the thing someone said.',
  'Pick up where the call left off.',
  'Every word, where you left it.',
  'Ask about one call or all of them.',
  'Turn a call into a follow-up.',
  'Catch up on what you missed.',
  'The short version of a long call.',
  'Prep the next call in a minute.',
  'What is still open from last week?',
  'Every promise, written down.',
  'Keep the details, skip the typing.',
  'The questions you forgot to ask.',
  'What did the client actually say?',
  'Action items, without the hunt.',
  'The meeting, minus the meeting.',
  'All your calls, one question away.',
  'Context for the next conversation.',
  'Patterns across every stand-up.',
  'What changed since last time?',
  'Quotes, numbers and names.',
  'Less note-taking, more listening.',
  'Draft the recap, then send it.',
  'Ask in your own words.',
  'A memory for every meeting.',
  'Who owns what, and by when.',
  'The detail you half remember.',
  'What has been decided so far?',
  'Notes that answer back.',
  'Hours of calls, one short answer.',
  'Look back without rewatching.',
  'Everything said, nothing lost.',
  'Your meeting history, on call.',
  'Start with a question.',
  'What did I promise, and to whom?',
  'Yesterday’s calls, in a sentence.'
]

let lines = OATS_START_LINES
let last = -1

/** Replaces the lines, for a product with its own voice. */
export function setStartLines(own: readonly string[]) {
  lines = own
  last = -1
}

/** A line for the greeting, at random, not the one shown last time. */
export function pickStartLine(random: () => number = Math.random): string {
  if (lines.length === 1) return lines[0]
  let i = Math.floor(random() * (lines.length - 1))
  if (i >= last && last >= 0) i += 1
  last = i
  return lines[i]
}
