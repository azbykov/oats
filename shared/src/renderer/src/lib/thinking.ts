/**
 * Words beside the thinking grain while an answer is on its way (ChatPanel.tsx, Answer). It starts
 * at "Thinking…" and changes every few seconds, as Granola's does ("Mulling…", "Simmering…"),
 * though ours come from the field and the mill. "Thinking…" turns up most often.
 */
export const THINKING_WORDS = [
  'Thinking…',
  'Thinking…',
  'Thinking…',
  'Mulling…',
  'Milling…',
  'Sifting…',
  'Threshing…',
  'Winnowing…',
  'Gathering…'
]

/** How often the word changes. */
export const THINKING_EVERY = 3000

/** The next word: any but the one showing. */
export function nextThinkingWord(current: string, random = Math.random) {
  const others = THINKING_WORDS.filter((w) => w !== current)
  return others[Math.floor(random() * others.length)] ?? current
}
