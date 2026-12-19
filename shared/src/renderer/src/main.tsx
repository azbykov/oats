import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { DictationMic } from './components/DictationMic'
import { DictationPill } from './components/DictationPill'
import { LiveIndicator } from './components/LiveIndicator'
import { MeetingPill } from './components/MeetingPill'
import { product } from './lib/product'
import './styles.css'

// The same bundle renders the floating windows: the "meeting detected" card (main/pill.ts)
// the live indicator (main/indicator.ts) and the dictation pill (main/dictation.ts); and the
// hidden window that records dictations on Windows (main/dictation-win.ts).
document.title = product.name
const floating = {
  '#pill': MeetingPill,
  '#indicator': LiveIndicator,
  '#dictation': DictationPill,
  '#dictation-mic': DictationMic
}[location.hash]
if (floating) document.documentElement.classList.add('pill')
const Root = floating ?? App

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>
)
