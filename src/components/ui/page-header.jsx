import { cn } from '@/lib/utils'

/**
 * The title block every page starts with: a 20px title, an optional muted
 * count beside it, a one-line subtitle, and the page's primary actions on the
 * right (pass them as children). Attio-style, matching the Clients page.
 */
export function PageHeader({ title, count, subtitle, children, className }) {
  return (
    <div className={cn('flex flex-wrap items-end justify-between gap-x-4 gap-y-3', className)}>
      <div className="min-w-0 space-y-1">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {title}
          {count > 0 && (
            <span className="ml-1.5 text-base font-normal tabular-nums text-muted-foreground/60">{count}</span>
          )}
        </h1>
        {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  )
}
