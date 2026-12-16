import { setLogoMark } from '../../../../shared/src/renderer/src/components/Logo'

// Rye's mark in the window: the ear of rye from resources/logo.svg, so the sidebar shows the
// same sign as the Dock rather than Oats's grain. Its colours come from theme.css. The shared
// logo turns what it draws by -32° at rest; the extra 32° keeps the ear at logo.svg's 18°.
setLogoMark(
  <g transform="rotate(50 32 32)" style={{ fill: 'var(--logo-grain)' }}>
    <path d="M32 20v35" style={{ stroke: 'var(--logo-grain)' }} strokeWidth="2.4" strokeLinecap="round" />
    <ellipse cx="32" cy="15.5" rx="4.3" ry="7.5" />
    <ellipse cx="25" cy="26.5" rx="4" ry="7.5" transform="rotate(-30 25 26.5)" />
    <ellipse cx="39" cy="26.5" rx="4" ry="7.5" transform="rotate(30 39 26.5)" />
    <ellipse cx="25" cy="38" rx="4" ry="7.5" transform="rotate(-30 25 38)" />
    <ellipse cx="39" cy="38" rx="4" ry="7.5" transform="rotate(30 39 38)" />
  </g>
)
