import { Link } from 'react-router-dom'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/**
 * One block of the dashboard: a 13px title with an optional count, a quiet
 * link to the full page, and the content. `framed` draws the border; tables
 * bring their own frame and loading rows.
 */
export default function DashboardSection({
  title,
  count,
  to,
  linkLabel = 'View all',
  framed = true,
  isLoading,
  error,
  className,
  children,
}) {
  return (
    <section className={cn('flex min-w-0 flex-col gap-2', className)}>
      <div className="flex h-6 items-center justify-between gap-3">
        <h2 className="text-[13px] font-semibold text-foreground">
          {title}
          {count > 0 && <span className="ml-1.5 font-normal tabular-nums text-muted-foreground">{count}</span>}
        </h2>
        {to && (
          <Link to={to} className="text-[13px] text-muted-foreground hover:text-foreground">
            {linkLabel}
          </Link>
        )}
      </div>
      {error ? (
        <p className="text-[13px] text-destructive">Could not load this section. {error.message}</p>
      ) : (
        <div className={cn('flex flex-1 flex-col', framed && 'overflow-hidden rounded-lg border')}>
          {isLoading && framed ? (
            <div className="divide-y">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex h-10 items-center px-3">
                  <Skeleton className="h-3.5 w-1/2 opacity-60" />
                </div>
              ))}
            </div>
          ) : (
            children
          )}
        </div>
      )}
    </section>
  )
}
