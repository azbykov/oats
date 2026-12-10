import { app, shell } from 'electron'
import type { LoginItem } from '../common/types'

// "Open when you log in": the system's own login item list is where this lives, not our settings,
// so turning it off in System Settings shows up here too.

export function loginItem(): LoginItem {
  // A dev run would register the bare Electron binary, which opens an empty Electron at login.
  if (!app.isPackaged) return { available: false, open: false, needsApproval: false }
  const s = app.getLoginItemSettings()
  return {
    available: process.platform === 'darwin' || process.platform === 'win32',
    open: s.openAtLogin,
    // macOS 13+ can keep a new login item waiting until the user allows it in System Settings.
    needsApproval: s.status === 'requires-approval'
  }
}

export function setLoginItem(open: boolean): LoginItem {
  if (loginItem().available) app.setLoginItemSettings({ openAtLogin: open })
  return loginItem()
}

export function openLoginItemSettings() {
  if (process.platform === 'darwin')
    void shell.openExternal('x-apple.systempreferences:com.apple.LoginItems-Settings.extension')
  else if (process.platform === 'win32') void shell.openExternal('ms-settings:startupapps')
}
