// Find in a note (⌘F), as in Granola. The matches are DOM Ranges over the note's text, so the
// editor's own DOM is never touched: their rounded marks are drawn in a layer under the text
// (FindField), and the current match's letters get the `find-current` highlight (styles.css).
// A match has to sit inside one text node, as in Granola.

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Where `query` occurs in `text`, ignoring case: [start, end) pairs, left to right, not overlapping. */
export function matchesIn(text: string, query: string): [number, number][] {
  const q = query.trim()
  if (!q) return []
  return [...text.matchAll(new RegExp(escape(q), 'giu'))].map((m) => [m.index, m.index + m[0].length])
}

/** The matches of `query` under `root`, in document order; text under [data-no-find] is skipped. */
export function findRanges(root: Node, query: string): Range[] {
  if (!query.trim()) return []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('[data-no-find]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
  })
  const ranges: Range[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    for (const [start, end] of matchesIn(n.textContent ?? '', query)) {
      const r = new Range()
      r.setStart(n, start)
      r.setEnd(n, end)
      ranges.push(r)
    }
  }
  return ranges
}

/** A match's place in `layer`, one box per line it runs over, a little wider than the letters. */
export interface Box {
  x: number
  y: number
  width: number
  height: number
}

const PAD = 2

/** Where each match sits relative to `layer`, for the rounded marks drawn under the text. */
export function boxesOf(ranges: Range[], layer: Element): Box[][] {
  const base = layer.getBoundingClientRect()
  return ranges.map((r) =>
    [...r.getClientRects()].map((c) => ({
      x: c.left - base.left - PAD,
      y: c.top - base.top,
      width: c.width + PAD * 2,
      height: c.height
    }))
  )
}

/** Gives the current match's letters a dark ink over its bright mark; with no range it clears it. */
export function paintCurrent(range: Range | undefined) {
  if (typeof CSS === 'undefined' || !CSS.highlights) return
  if (range) CSS.highlights.set('find-current', new Highlight(range))
  else CSS.highlights.delete('find-current')
}

/** The next match to show after moving by `step` (±1) from `index`, going round at either end. */
export function stepIndex(index: number, step: number, count: number) {
  return count ? (((index + step) % count) + count) % count : 0
}
