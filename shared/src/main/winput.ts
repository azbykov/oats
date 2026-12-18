import { app } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

// native/winput: what dictation needs from Windows that Electron has no API for (the hold
// key, Ctrl+V, the clipboard as it was, the app in front, password fields). See winput.cc.

export type WinKey = 'ralt' | 'rctrl'
export type WinKeyEvent = 'press' | 'release' | 'other' | 'escape'

export interface ClipboardItem {
  format: number
  data: Buffer
}

export interface ForegroundApp {
  pid: number
  /** The program's file name, "slack.exe". */
  exe: string
  path: string
  /** Its own name, "Slack". */
  name: string
  title: string
}

export interface WinInput {
  /** False when Windows refused the keyboard hook. `ms` is the event's own time. */
  startKeys(key: WinKey, onKey: (event: WinKeyEvent, ms: number) => void): boolean
  stopKeys(): void
  setHoldKey(key: WinKey): void
  captureEscape(on: boolean): void
  isKeyDown(): boolean
  /** False when the keys didn't go through, e.g. into a window run as administrator. */
  paste(): boolean
  clipboardSequence(): number
  saveClipboard(): ClipboardItem[]
  restoreClipboard(items: ClipboardItem[]): boolean
  setClipboardText(text: string): boolean
  foreground(): ForegroundApp | null
  focusInfo(): Promise<{ secure: boolean; before: string | null }>
}

let addon: WinInput | null | undefined

export function winInput(): WinInput | null {
  if (addon !== undefined) return addon
  if (process.platform !== 'win32') return (addon = null)
  const candidates = [
    app.isPackaged ? join(process.resourcesPath, 'oats_winput.node') : undefined,
    // Unpackaged, the app runs from apps/<name>; native/ is at the repository root.
    join(app.getAppPath(), '..', '..', 'native', 'winput', 'build', 'Release', 'oats_winput.node')
  ]
  const path = candidates.find((p) => p && existsSync(p))
  try {
    addon = path ? (require(path) as WinInput) : null
  } catch (err) {
    console.error('Failed to load the Windows input addon', err)
    addon = null
  }
  return addon
}
