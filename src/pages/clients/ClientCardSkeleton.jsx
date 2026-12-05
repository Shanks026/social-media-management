import { Skeleton } from '@/components/ui/skeleton'

/** Placeholder with the same shape as ClientCard: identity, workflow bar, footer. */
export function ClientCardSkeleton() {
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border/80 bg-background p-4">
      <div className="flex items-center gap-3">
        <Skeleton className="size-9 rounded-md" />
        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-3 w-24" />
        </div>
      </div>
      <div className="space-y-2">
        <Skeleton className="h-1.5 w-full rounded-full" />
        <Skeleton className="h-3 w-40" />
      </div>
      <div className="flex items-center justify-between border-t border-border/60 pt-3">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-4 w-12" />
      </div>
    </div>
  )
}
