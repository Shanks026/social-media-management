import { Link } from 'react-router-dom'
import { statusTone } from '@/lib/statusTone'
import { statusLabel } from '@/lib/domain/deliverableStatus'
import { cn } from '@/lib/utils'

// Attio-style badge: small, softly rounded, tinted, a dot instead of an icon.
function FlowBadge({ status }) {
  const tone = statusTone('deliverable', status)
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs font-medium',
        tone.badge,
      )}
    >
      <span className={cn('size-1.5 rounded-full', tone.dot)} aria-hidden />
      {statusLabel(status)}
    </span>
  )
}

// The Deliverable flow, shown with the same badges the app uses.
const WORKFLOW = [
  { status: 'DRAFT', text: 'Create deliverables for any client or campaign.' },
  { status: 'SUBMITTED', text: 'Your team reviews the work before it goes out.' },
  { status: 'PENDING_APPROVAL', text: 'Clients approve from a link, with no account.' },
  { status: 'NEEDS_REVISION', text: 'If they ask for changes, a new version starts.' },
  { status: 'PUBLISHED', text: 'Publish and keep a record of what shipped.' },
]

/** Two-column shell for the sign-in and sign-up screens: workflow on the left, form on the right. */
export default function AuthLayout({ children }) {
  return (
    <div className="min-h-screen w-full bg-background grid lg:grid-cols-2">
      {/* Left: the workflow, kept short. Hidden on small screens. */}
      <aside className="hidden lg:flex flex-col justify-between border-r bg-muted/40 px-12 py-10">
        <div className="flex items-center gap-2.5">
          <img
            src="/TerceroIcon.svg"
            alt=""
            className="size-6 object-contain dark:invert"
          />
          <span className="text-sm font-semibold tracking-tight">Tercero</span>
        </div>

        <div className="max-w-md space-y-8">
          <div className="space-y-2">
            <h2 className="text-xl font-semibold tracking-tight">
              Run your agency from one place.
            </h2>
            <p className="text-[13px] text-muted-foreground">
              From the first proposal to the final invoice.
            </p>
          </div>

          {/* Timeline: a rail on the left, one node per step */}
          <ol className="relative ml-1 border-l border-border/60">
            {WORKFLOW.map((step) => (
              <li key={step.status} className="relative flex flex-col items-start gap-1 pb-5 pl-5 last:pb-0">
                {/* Neutral node: the badge carries the colour */}
                <span
                  className="absolute -left-[4.5px] top-1.5 size-2 rounded-full bg-muted-foreground/40 ring-4 ring-muted"
                  aria-hidden
                />
                <FlowBadge status={step.status} />
                <p className="text-[13px] leading-5 text-muted-foreground">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>

        <p className="text-xs text-muted-foreground">
          <Link to="/policies" target="_blank" className="hover:text-foreground hover:underline underline-offset-4">
            Policies
          </Link>
        </p>
      </aside>

      {/* Right: the form */}
      <main className="flex items-center justify-center px-6 py-16">
        <div className="w-full max-w-[360px] space-y-6">
          {/* The mark shows here only when the left panel is hidden */}
          <div className="flex justify-center lg:hidden">
            <img
              src="/TerceroIcon.svg"
              alt="Tercero"
              className="size-8 object-contain dark:invert"
            />
          </div>
          {children}
        </div>
      </main>
    </div>
  )
}
