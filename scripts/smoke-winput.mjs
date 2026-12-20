// Smoke test for the packaged Windows input addon (dictation's keys, pasting, clipboard and
// the app in front): loads resources/oats_winput.node through the built app's own executable
// (ELECTRON_RUN_AS_NODE) and calls what can run without a person at the keyboard.
//
//   node scripts/smoke-winput.mjs dist/win-unpacked

import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { appExecutable } from './app-exe.mjs'

const appDir = process.argv[2] && resolve(process.argv[2])
if (!appDir) {
  console.error('usage: node scripts/smoke-winput.mjs <unpacked app>')
  process.exit(2)
}
const addon = join(appDir, 'resources', 'oats_winput.node')
if (!existsSync(addon)) {
  console.error(`✗ missing ${addon}`)
  process.exit(1)
}

// Runs inside the app's executable, so the addon loads the way Oats loads it.
const probe = `
const w = require(${JSON.stringify(addon)})
const out = { functions: Object.keys(w).sort() }
out.foreground = w.foreground()
out.sequence = w.clipboardSequence()
const saved = w.saveClipboard()
out.setText = w.setClipboardText('oats winput smoke')
out.sequenceChanged = w.clipboardSequence() !== out.sequence
out.restored = w.restoreClipboard(saved)
out.keys = w.startKeys('ralt', () => {})
out.keyDown = w.isKeyDown()
w.stopKeys()
w.focusInfo().then((f) => {
  out.focus = f
  console.log(JSON.stringify(out))
  process.exit(0)
})
`
const probeFile = join(mkdtempSync(join(tmpdir(), 'oats-winput-')), 'probe.cjs')
writeFileSync(probeFile, probe)
try {
  const result = JSON.parse(
    execFileSync(appExecutable(appDir), [probeFile], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      encoding: 'utf8',
      timeout: 30_000
    }).trim().split('\n').at(-1)
  )
  console.log(JSON.stringify(result, null, 2))
  const want = ['captureEscape', 'clipboardSequence', 'focusInfo', 'foreground', 'isKeyDown', 'paste', 'restoreClipboard',
    'saveClipboard', 'setClipboardText', 'setHoldKey', 'startKeys', 'stopKeys']
  const missing = want.filter((f) => !result.functions.includes(f))
  if (missing.length) throw new Error(`missing functions: ${missing.join(', ')}`)
  if (typeof result.focus?.secure !== 'boolean') throw new Error('focusInfo gave no answer')
  if (!result.setText || !result.sequenceChanged) throw new Error('could not write the clipboard')
  // A CI runner may have no interactive desktop for a keyboard hook: reported, not failed.
  if (!result.keys) console.warn('! the keyboard hook was refused here; on a desktop it must start')
  console.log('All winput checks passed.')
} catch (err) {
  console.error(`✗ ${err.message}`)
  process.exit(1)
}
