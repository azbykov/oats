import { nativeImage, Tray } from 'electron'

// The next meeting in the macOS menu bar ("Standup · in 12 min"). The window works out the text from
// the events it already has and sends it here; null takes the item away.

let tray: Tray | null = null

export function setMenuBarMeeting(text: string | null, onClick: () => void) {
  if (process.platform !== 'darwin') return
  if (!text) {
    tray?.destroy()
    tray = null
    return
  }
  if (!tray) {
    tray = new Tray(nativeImage.createEmpty())
    tray.on('click', onClick)
  }
  tray.setTitle(text, { fontType: 'monospacedDigit' })
}
