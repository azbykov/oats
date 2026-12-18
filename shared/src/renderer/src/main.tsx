import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { DictationPill } from './components/DictationPill'
import { LiveIndicator } from './components/LiveIndicator'
import { MeetingPill } from './components/MeetingPill'
import { product } from './lib/product'
import './styles.css'

// The same bundle renders the floating windows: the "meeting detected" card (main/pill.ts)
// the live indicator (main/indicator.ts) and the dictation pill (main/dictation.ts).
document.title = product.name
const floating = { '#pill': MeetingPill, '#indicator': LiveIndicator, '#dictation': DictationPill }[location.hash]
if (floating) document.documentElement.classList.add('pill')
const Root = floating ?? App

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>
)
