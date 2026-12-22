import type { Settings } from '../../../common/types'
import { product } from './product'
import { useStore } from './store'

// The words the user decided on: hidden always, or no names at all. A word is on one list only.

const same = (a: string) => {
  const key = a.trim().toLowerCase()
  return (b: string) => b.trim().toLowerCase() === key
}

type Lists = Pick<Settings, 'hiddenWords' | 'allowedWords'>

/** The lists with `hide` and `allow` put on them, newest first. */
export function decided(lists: Lists, { hide = [], allow = [] }: { hide?: string[]; allow?: string[] }): Lists {
  const clean = (words: string[]) => words.map((w) => w.trim()).filter((w, i, all) => w && all.findIndex(same(w)) === i)
  const [h, a] = [clean(hide), clean(allow)]
  const without = (list: string[], words: string[]) => list.filter((w) => !words.some(same(w)))
  return {
    hiddenWords: [...h, ...without(lists.hiddenWords, [...h, ...a])],
    allowedWords: [...a, ...without(lists.allowedWords, [...h, ...a])]
  }
}

export function decide(words: { hide?: string[]; allow?: string[] }) {
  const { data, updateSettings } = useStore.getState()
  updateSettings(decided(data!.settings, words))
}

/**
 * Words of a text about to be sent that look like names and nobody has decided on yet; none in an
 * app that hides nothing. Rejects when names can't be hidden at all.
 */
export async function wordsToAsk(texts: string[]): Promise<string[]> {
  if (!product.features.hidesNames) return []
  try {
    return await window.oats.unsureNames(texts.join('\n\n'))
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, '')
    // The request will stop at the same word, and that error asks about it.
    if (/could not be hidden/.test(message)) return []
    throw new Error(message)
  }
}

export const openSent = () => useStore.getState().navigate({ view: 'settings', tab: 'privacy', sub: 'sent' })
