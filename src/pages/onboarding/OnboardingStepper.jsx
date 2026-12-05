import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Vertical progress rail for the onboarding wizard.
 *
 * `steps` is an array of `{ label, description }`. Completed steps are clickable
 * (to go back); upcoming ones are not. `lockedBefore` seals off steps whose data
 * has already been committed, so a user can't navigate back and re-submit it.
 */
export default function OnboardingStepper({
  steps,
  current,
  onStepClick,
  lockedBefore = 0,
}) {
  return (
    <ol className="space-y-0">
      {steps.map((step, i) => {
        const isDone = i < current
        const isActive = i === current
        const isLast = i === steps.length - 1
        const canClick =
          isDone && i >= lockedBefore && typeof onStepClick === 'function'

        return (
          <li key={step.label} className={cn('relative flex gap-3', !isLast && 'pb-6')}>
            {/* Connector — runs from below this node to the next one */}
            {!isLast && (
              <span
                aria-hidden
                className={cn(
                  'absolute left-2.5 top-6 -ml-px h-[calc(100%-1.5rem)] w-px transition-colors',
                  isDone ? 'bg-foreground/30' : 'bg-border/70',
                )}
              />
            )}

            <button
              type="button"
              disabled={!canClick}
              onClick={() => canClick && onStepClick(i)}
              className={cn(
                'group flex flex-1 items-start gap-3 text-left',
                canClick ? 'cursor-pointer' : 'cursor-default',
              )}
            >
              <span
                className={cn(
                  'relative z-10 flex size-5 shrink-0 items-center justify-center rounded-full border bg-background text-[11px] font-medium transition-colors',
                  isDone &&
                    'border-primary bg-primary text-primary-foreground group-hover:opacity-80',
                  isActive && 'border-primary text-primary ring-2 ring-primary/10',
                  !isDone && !isActive && 'border-border text-muted-foreground/60',
                )}
              >
                {isDone ? <Check className="size-3" strokeWidth={3} /> : i + 1}
              </span>

              <span className="min-w-0 -mt-px">
                <span
                  className={cn(
                    'block text-[13px] font-medium leading-5 transition-colors',
                    isActive
                      ? 'text-foreground'
                      : isDone
                        ? 'text-muted-foreground group-hover:text-foreground'
                        : 'text-muted-foreground/60',
                  )}
                >
                  {step.label}
                </span>
                {step.description && (
                  <span
                    className={cn(
                      'block text-xs transition-colors',
                      isActive
                        ? 'text-muted-foreground'
                        : 'text-muted-foreground/50',
                    )}
                  >
                    {step.description}
                  </span>
                )}
              </span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}
