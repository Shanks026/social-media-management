import { UserRoundPlus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MemberAvatar } from '@/components/MemberAvatar'

/**
 * The @mention suggestions. With `showAccess` they are split into people who
 * already have access and people who will be given it by being mentioned.
 */
export function MentionMenu({ matches, activeIndex, onHover, onSelect, direction, showAccess }) {
  return (
    <div
      className={cn(
        'absolute left-0 z-50 w-64 rounded-md border bg-popover shadow-lg p-1',
        direction === 'down' ? 'top-full mt-2' : 'bottom-full mb-2',
      )}
    >
      <div className="max-h-56 overflow-y-auto">
        {matches.map((m, i) => {
          // Headers sit inline at the boundary rather than grouping into two
          // lists, so `i` stays the index the keyboard navigation uses.
          const first = i === 0
          const groupChanged = !first && matches[i - 1].hasAccess !== m.hasAccess
          return (
            <div key={m.id}>
              {showAccess && (first || groupChanged) && (
                <p className={cn(
                  'px-2 pb-1 text-[11px] font-medium text-muted-foreground',
                  first ? 'pt-1' : 'mt-1 border-t border-border/60 pt-2',
                )}>
                  {m.hasAccess ? 'Has access' : 'Will be given access'}
                </p>
              )}
              <button
                type="button"
                onMouseDown={(e) => { e.preventDefault(); onSelect(m) }}
                onMouseEnter={() => onHover(i)}
                className={cn(
                  'w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-left transition-colors',
                  i === activeIndex ? 'bg-muted' : 'hover:bg-muted/60',
                )}
              >
                {m.special ? (
                  <span
                    className={cn(
                      'flex size-5 shrink-0 items-center justify-center rounded-full',
                      m.special === 'important'
                        ? 'bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-400'
                        : 'bg-indigo-100 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400',
                    )}
                  >
                    <m.icon className="size-3" />
                  </span>
                ) : (
                  <MemberAvatar member={m} size="size-5" />
                )}
                <span className="truncate">{m.name}</span>
                {showAccess && !m.hasAccess && (
                  <UserRoundPlus className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
                )}
              </button>
            </div>
          )
        })}
      </div>
      {/* Says what the second group does, at the moment of choosing: the grant
          is a real consequence and should not be discovered after the fact. */}
      {showAccess && matches.some((m) => !m.hasAccess) && (
        <p className="border-t border-border/60 px-2 pt-2 pb-1 text-[11px] leading-relaxed text-muted-foreground">
          Mentioning someone without access adds them as a participant — they
          will be able to see and act on this task.
        </p>
      )}
    </div>
  )
}
