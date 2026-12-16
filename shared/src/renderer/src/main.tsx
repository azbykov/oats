import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { LiveIndicator } from './components/LiveIndicator'
import { MeetingPill } from './components/MeetingPill'
import { product } from './lib/product'
import './styles.css'

// The same bundle renders the floating windows: the "meeting detected" card (main/pill.ts)
// and the live indicator (main/indicator.ts).
document.title = product.name
const floating = { '#pill': MeetingPill, '#indicator': LiveIndicator }[location.hash]
if (floating) document.documentElement.classList.add('pill')
const Root = floating ?? App

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>
)
