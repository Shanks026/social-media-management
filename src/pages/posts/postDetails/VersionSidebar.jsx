import { useNavigate } from 'react-router-dom'
import { format, formatDistanceToNow } from 'date-fns'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Badge } from '@/components/ui/badge'
import StatusBadge from '@/components/StatusBadge'
import { MemberAvatar } from '@/components/MemberAvatar'
import { displayStatus } from '@/lib/domain/deliverableStatus'
import { cn } from '@/lib/utils'

/**
 * A deliverable's versions as a vertical timeline in a side sheet, newest
 * on top: a neutral node on one line that joins them,
 * then "Version N", its status, who made it and when, and the Client's
 * feedback that led to the next version. Opening one navigates to it.
 */
export default function VersionHistorySheet({ open, onOpenChange, versions = [], currentVersionId, clientId, members = [] }) {
  const navigate = useNavigate()
  const memberOf = (id) => members.find((m) => m.member_user_id === id)

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-md">
        <SheetHeader className="border-b px-5 py-4">
          <SheetTitle className="text-base">Version history</SheetTitle>
          <SheetDescription className="text-[13px]">
            {versions.length} {versions.length === 1 ? 'version' : 'versions'}. A new version starts when the Client asks
            for changes.
          </SheetDescription>
        </SheetHeader>

        <ol className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {versions.map((v, index) => {
            const isCurrent = v.id === currentVersionId
            const isLatest = index === 0
            const isLast = index === versions.length - 1
            const author = memberOf(v.created_by)
            const status = displayStatus(v)
            return (
              <li key={v.id} className="relative flex gap-3 pb-5 last:pb-0">
                {/* The line joining this version to the one before it */}
                {!isLast && <span aria-hidden className="absolute top-4 bottom-0 left-[7px] w-px bg-border" />}
                {/* A neutral node; the status badge carries the colour. */}
                <span
                  aria-hidden
                  className={cn(
                    'relative mt-1 flex size-[15px] shrink-0 items-center justify-center rounded-full bg-background ring-1',
                    isCurrent ? 'ring-foreground/50' : 'ring-border',
                  )}
                >
                  <span className={cn('size-1.5 rounded-full', isCurrent ? 'bg-foreground' : 'bg-muted-foreground/40')} />
                </span>

                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false)
                    if (!isCurrent) navigate(`/clients/${clientId}/deliverables/${v.id}`)
                  }}
                  aria-current={isCurrent ? 'page' : undefined}
                  className={cn(
                    '-mt-1 min-w-0 flex-1 rounded-lg px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isCurrent ? 'bg-muted' : 'hover:bg-muted/60',
                  )}
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-medium text-foreground">Version {v.version_number}</span>
                    {isLatest && (
                      <Badge variant="neutral" size="sm">
                        Latest
                      </Badge>
                    )}
                    {isCurrent && !isLatest && (
                      <Badge variant="outline" size="sm">
                        Viewing
                      </Badge>
                    )}
                    <StatusBadge status={status} size="sm" className="ml-auto" />
                  </span>

                  <span className="mt-1.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    {author && (
                      <>
                        <MemberAvatar member={author} size="size-4" className="text-[8px]" />
                        <span className="truncate text-foreground/80">{author.full_name}</span>
                        <span aria-hidden>·</span>
                      </>
                    )}
                    <span className="shrink-0" title={format(new Date(v.created_at), "d MMM yyyy '·' h:mm a")}>
                      {formatDistanceToNow(new Date(v.created_at), { addSuffix: true })}
                    </span>
                  </span>

                  {v.client_notes && (
                    <span className="mt-2 block border-l-2 border-pink-400 pl-2 text-xs leading-relaxed text-muted-foreground italic">
                      “{v.client_notes}”
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ol>
      </SheetContent>
    </Sheet>
  )
}
