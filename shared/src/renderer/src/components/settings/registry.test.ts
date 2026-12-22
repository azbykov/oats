import { beforeAll, expect, test } from 'vitest'
import { product as oats } from '../../../../../../apps/oats/src/product'
import { product as rye } from '../../../../../../apps/rye/src/product'
import { DEFAULT_SETTINGS } from '../../../../common/defaults'
import type { Settings } from '../../../../common/types'

// The registry decides which settings an app shows, finds in ⌘K and lets a link open: what Rye
// leaves out must not turn up there either.

type Registry = typeof import('./registry')
type ProductModule = typeof import('../../lib/product')
let registry: Registry
let productModule: ProductModule

beforeAll(async () => {
  // platform.ts reads the preload's bridge when it loads.
  ;(globalThis as { window?: unknown }).window = { oats: { platform: 'darwin' } }
  productModule = await import('../../lib/product')
  // As in the app, a profile is in place before the registry reads its texts.
  productModule.setProduct(oats)
  registry = await import('./registry')
})

const settings = (patch: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...patch })
const ids = (query: string, s = settings()) => registry.searchSettings(query, s).map((r) => r.setting ?? `page:${r.page}`)

test('Rye finds no Notion and no cloud transcription', () => {
  productModule.setProduct(rye)
  expect(ids('notion')).toEqual([])
  expect(ids('deepgram')).toEqual([])
  expect(registry.pageVisible('integrations')).toBe(false)
  expect(ids('hide word')).toEqual(['always-hide'])
  expect(registry.settingVisible('speech-to-text', { mac: true, settings: settings() })).toBe(false)
})

test('Oats finds them', async () => {
  productModule.setProduct(oats)
  const { setCloudTranscription } = await import('../../lib/cloud')
  setCloudTranscription({} as never)
  expect(ids('notion')).toEqual(['page:integrations', 'notion'])
  // Oats hides nothing, so it doesn't speak of it.
  expect(ids('hide word')).toEqual([])
  expect(registry.pageVisible('privacy')).toBe(false)
  expect(ids('deepgram')).toContain('speech-to-text')
  expect(ids('deepgram', settings({ transcriptionProvider: 'deepgram' }))).toContain('deepgram-key')
})

test('rows for another AI provider are not found', () => {
  productModule.setProduct(oats)
  expect(ids('api key', settings({ aiProvider: 'anthropic' }))).toEqual(['anthropic-key'])
  expect(ids('api key', settings({ aiProvider: 'openai' }))).toEqual(['openai-key'])
})
