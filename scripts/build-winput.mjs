// Builds native/winput (dictation's keys, pasting and the app in front on Windows) with
// node-gyp. It is N-API, so one build serves every Electron version; the Visual Studio that
// CI's windows-latest has compiles it. Anywhere else, e.g. cross-building the installer on
// a Mac, it warns and builds nothing: that Oats then can't dictate.
//
//   node scripts/build-winput.mjs        (npm run dist:win runs it)

import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const dir = join(import.meta.dirname, '..', 'native', 'winput')
const out = join(dir, 'build', 'Release', 'oats_winput.node')

if (process.platform !== 'win32') {
  console.warn('build-winput: not on Windows, skipped; this installer will have no dictation.')
  process.exit(0)
}
execFileSync('npx', ['-y', 'node-gyp@12.1.0', 'rebuild', '--arch=x64'], { cwd: dir, stdio: 'inherit', shell: true })
if (!existsSync(out)) throw new Error(`build-winput: ${out} was not built`)
console.log(`build-winput: ${out}`)
