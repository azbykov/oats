import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { isMac } from '../../lib/platform'
import { useStore } from '../../lib/store'
import { setting as settingDef, settingVisible, type SettingId } from './registry'

// The pieces every settings page is built from, laid out like Granola's: a page with a serif title,
// grey group titles over white cards, and rows of icon · title and description · control.

export function SettingsPage({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-2xl px-6 pt-3 pb-16">
      <div className="mb-5 flex flex-col gap-1 px-2">
        <h1 className="font-display text-h2 font-light text-ink-strong">{title}</h1>
        {description && <div className="text-[13px] text-ink-secondary">{description}</div>}
      </div>
      {children}
    </div>
  )
}

/** `action` sits on the right of the title, like Reset over the visible calendars. */
export function GroupTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-4 px-2">
      <h2 className="text-sm text-ink-secondary">{children}</h2>
      {action}
    </div>
  )
}

export function Card({ children }: { children: ReactNode }) {
  return (
    <div className="relative mb-6 overflow-hidden rounded-2xl bg-surface-elevated ring-1 ring-hairline last:mb-0">
      {children}
    </div>
  )
}

/** A grey square with the row's icon. */
export function IconTile({ children }: { children: ReactNode }) {
  return (
    <div aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-fill-soft text-ink-secondary">
      {children}
    </div>
  )
}

/** Whether the registry shows these settings here: for hiding a whole group when none of its rows are left. */
export function useVisible() {
  const settings = useStore((s) => s.data!.settings)
  return (...ids: SettingId[]) => ids.some((id) => settingVisible(id, { mac: isMac, settings }))
}

/**
 * One setting. `children` is the control on the right; `below` is wider content (a list, an input)
 * under the text. `setting` is its id in the registry: the row takes its title from there, isn't drawn
 * where the registry hides it, and is what links and ⌘K scroll to. `marker` goes where the icon would,
 * without the grey tile: a calendar's colour.
 */
export function Row({
  setting,
  icon,
  marker,
  title,
  description,
  children,
  below
}: {
  setting?: SettingId
  icon?: ReactNode
  marker?: ReactNode
  title?: ReactNode
  description?: ReactNode
  children?: ReactNode
  below?: ReactNode
}) {
  const visible = useVisible()
  if (setting && !visible(setting)) return null
  return (
    <div data-setting-id={setting} className="group/row relative flex gap-3.5 px-4 py-2.5 outline-none">
      <div className="settings-divider pointer-events-none absolute inset-x-4 top-0 group-first/row:hidden" />
      {icon && <IconTile>{icon}</IconTile>}
      {marker && <div className="flex h-6 shrink-0 items-center">{marker}</div>}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {/* As tall as the icon tile beside it; without one, as the switch. */}
        <div className={`flex items-center gap-4 ${icon ? 'min-h-8' : 'min-h-6'}`}>
          <div className="flex min-w-0 flex-1 flex-col gap-px">
            <div className="text-[13px] leading-[18px] text-ink-primary">{title ?? (setting && settingDef(setting).title)}</div>
            {description && (
              <div className="text-xs leading-4 text-ink-secondary [&_a]:underline [&_a:hover]:text-ink-accent">
                {description}
              </div>
            )}
          </div>
          {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
        </div>
        {below}
      </div>
    </div>
  )
}

/**
 * A row that opens a page of its own, like Granola's History or Dictionary: the whole row is the
 * button, with a chevron. `value` sits before the chevron (a count, a key).
 */
export function NavRow({
  setting,
  icon,
  title,
  description,
  value,
  onClick
}: {
  setting?: SettingId
  icon?: ReactNode
  title?: ReactNode
  description?: ReactNode
  value?: ReactNode
  onClick: () => void
}) {
  const visible = useVisible()
  if (setting && !visible(setting)) return null
  return (
    <button
      type="button"
      data-setting-id={setting}
      onClick={onClick}
      className="group/row relative flex w-full cursor-default gap-3.5 px-4 py-2.5 text-left outline-none hover:bg-fill-soft"
    >
      <div className="settings-divider pointer-events-none absolute inset-x-4 top-0 group-first/row:hidden" />
      {icon && <IconTile>{icon}</IconTile>}
      <div className={`flex min-w-0 flex-1 items-center gap-4 ${icon ? 'min-h-8' : 'min-h-6'}`}>
        <div className="flex min-w-0 flex-1 flex-col gap-px">
          <div className="text-[13px] leading-[18px] text-ink-primary">{title ?? (setting && settingDef(setting).title)}</div>
          {description && <div className="text-xs leading-4 text-ink-secondary">{description}</div>}
        </div>
        {value !== undefined && <div className="shrink-0 text-xs text-ink-tertiary">{value}</div>}
        <ChevronRight size={16} className="shrink-0 text-ink-tertiary" />
      </div>
    </button>
  )
}

export function Switch({
  checked,
  onChange,
  disabled,
  label
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  label?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-[34px] shrink-0 cursor-default rounded-full transition-colors disabled:opacity-40 ${checked ? 'bg-fill-accent' : 'bg-fill-soft-hover'}`}
    >
      <span
        className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform ${checked ? 'translate-x-[14px]' : ''}`}
      />
    </button>
  )
}

export function Select<T extends string>({
  value,
  options,
  onChange,
  disabled,
  className = 'w-44'
}: {
  value: T
  options: readonly { id: T; label: string }[]
  onChange: (value: T) => void
  disabled?: boolean
  className?: string
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as T)}
      className={`h-8 rounded-lg border border-hairline bg-fill-input px-2.5 text-[13px] text-ink-primary outline-none focus:border-ink-accent ${className}`}
    >
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  )
}
