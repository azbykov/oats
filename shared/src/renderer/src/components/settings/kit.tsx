import type { ReactNode } from 'react'
import { isMac } from '../../lib/platform'
import { useStore } from '../../lib/store'
import { setting as settingDef, settingVisible, type SettingId } from './registry'

// The pieces every settings page is built from, laid out like Granola's: a page with a serif title,
// grey group titles over white cards, and rows of icon · title and description · control.

export function SettingsPage({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-2xl px-6 pt-3 pb-16">
      <div className="mb-6 flex flex-col gap-1.5 px-2">
        <h1 className="font-display text-[28px] tracking-tight text-ink-strong">{title}</h1>
        {description && <div className="text-[13px] text-ink-secondary">{description}</div>}
      </div>
      {children}
    </div>
  )
}

export function GroupTitle({ children }: { children: ReactNode }) {
  return <h2 className="mb-2 px-2 text-sm text-ink-secondary">{children}</h2>
}

export function Card({ children }: { children: ReactNode }) {
  return (
    <div className="relative mb-8 overflow-hidden rounded-2xl bg-surface-elevated ring-1 ring-hairline last:mb-0">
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
 * where the registry hides it, and is what links and ⌘K scroll to.
 */
export function Row({
  setting,
  icon,
  title,
  description,
  children,
  below
}: {
  setting?: SettingId
  icon?: ReactNode
  title?: ReactNode
  description?: ReactNode
  children?: ReactNode
  below?: ReactNode
}) {
  const visible = useVisible()
  if (setting && !visible(setting)) return null
  return (
    <div data-setting-id={setting} className="group/row relative flex gap-4 px-4 py-[15px]">
      <div className="settings-divider pointer-events-none absolute inset-x-4 top-0 group-first/row:hidden" />
      {icon && <IconTile>{icon}</IconTile>}
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className={`flex gap-4 ${description ? 'items-start' : 'min-h-8 items-center'}`}>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="text-sm text-ink-primary">{title ?? (setting && settingDef(setting).title)}</div>
            {description && (
              <div className="text-xs leading-snug text-ink-secondary [&_a]:underline [&_a:hover]:text-ink-accent">
                {description}
              </div>
            )}
          </div>
          {children && <div className={`flex shrink-0 items-center gap-2 ${description ? 'mt-1' : ''}`}>{children}</div>}
        </div>
        {below}
      </div>
    </div>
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
