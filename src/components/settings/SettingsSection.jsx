import { cn } from '@/lib/utils'

/**
 * The building blocks of a settings window section, Attio style: a group with
 * a 13px title and muted description, rows of label + description on the left
 * and the control on the right, separated by hairlines inside one bordered
 * card. Fields stack a 13px label over a 32px input.
 */

export function SettingsGroup({ title, description, action, children, className }) {
  return (
    <section className={cn('space-y-3', className)}>
      {(title || action) && (
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            {title && <h3 className="text-[13px] font-semibold text-foreground">{title}</h3>}
            {description && <p className="text-[13px] text-muted-foreground">{description}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

/** A bordered card whose children are SettingsRows, divided by hairlines. */
export function SettingsCard({ children, className }) {
  return <div className={cn('divide-y rounded-lg border bg-card', className)}>{children}</div>
}

/** One row in a SettingsCard: what it is on the left, its control on the right. */
export function SettingsRow({ icon: Icon, label, description, children, className }) {
  return (
    <div className={cn('flex min-h-12 items-center justify-between gap-4 px-4 py-3', className)}>
      <div className="flex min-w-0 items-start gap-2.5">
        {Icon && <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />}
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-foreground">{label}</p>
          {description && <p className="text-[13px] text-muted-foreground">{description}</p>}
        </div>
      </div>
      {children != null && <div className="flex shrink-0 items-center gap-2 text-[13px]">{children}</div>}
    </div>
  )
}

/** A form field: 13px label, the control, an optional hint underneath. */
export function SettingsField({ label, htmlFor, hint, children, className }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-foreground">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

/** The class for a 32px, 13px input inside a settings section. */
export const SETTINGS_INPUT = 'h-8 text-[13px] md:text-[13px]'
