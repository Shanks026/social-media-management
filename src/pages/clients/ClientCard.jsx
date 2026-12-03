import { cn } from '@/lib/utils'
import TierBadge from '@/components/TierBadge'
import { PlatformStack } from '@/components/PlatformIcon'
import IndustryBadge from './IndustryBadge'
import { clientTypeLabel } from '@/lib/domain/clientEngagement'
import { ClientAvatar, NextPost, PIPELINE_STAGES, PipelineSummary } from './clientDisplay'

// One continuous bar for the deliverable workflow, Attio style: a thin muted
// track with a rounded segment per stage, in workflow order, sized by count
// and coloured by the shared status tones. Under it, chips name only what is
// stalled (awaiting approval, needs revision), so the card says in words what
// the colours mean. Hover the bar for every count.
const BAR_ORDER = ['drafts', 'pending', 'revisions', 'approved', 'scheduled']

function WorkflowBar({ pipeline }) {
  const stages = BAR_ORDER.map((key) => PIPELINE_STAGES.find((s) => s.key === key)).map((s) => ({
    ...s,
    n: pipeline[s.key] || 0,
  }))
  const summary = stages.map((s) => `${s.label}: ${s.n}`).join(', ')
  return (
    <div className="flex h-1 w-full gap-[3px] rounded-full bg-muted" title={summary} aria-label={summary}>
      {stages
        .filter((s) => s.n > 0)
        .map((s) => (
          <div key={s.key} className={cn('h-full rounded-full', s.tone.dot)} style={{ flexGrow: s.n }} />
        ))}
    </div>
  )
}

const total = (pipeline) => BAR_ORDER.reduce((n, key) => n + (pipeline[key] || 0), 0)

export default function ClientCard({ client, onOpen }) {
  const pipeline = client.pipeline || {}
  const type = clientTypeLabel(client.client_type)
  const inWorkflow = total(pipeline)

  return (
    <button
      type="button"
      onClick={() => onOpen(client)}
      className={cn(
        'flex w-full flex-col gap-4 rounded-lg border border-border/80 bg-background p-4 text-left transition-colors',
        'hover:border-border hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
    >
      {/* Who */}
      <div className="flex w-full items-center gap-3">
        <ClientAvatar client={client} className="size-9 rounded-md" />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1">
            <span className="truncate text-sm font-medium text-foreground">{client.name}</span>
            <TierBadge tier={client.tier} />
          </div>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {client.is_internal ? (
              <span>Internal workspace</span>
            ) : (
              <>
                <IndustryBadge industryValue={client.industry} variant="plain" />
                {type && (
                  <>
                    <span aria-hidden>·</span>
                    <span className="truncate">{type}</span>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Where the work is */}
      <div className="w-full space-y-2">
        <WorkflowBar pipeline={pipeline} />
        <div className="flex min-h-5 items-center justify-between gap-3 text-xs">
          <PipelineSummary
            pipeline={pipeline}
            urgentOnly
            empty={
              <span className="truncate text-muted-foreground">
                {inWorkflow ? 'Nothing waiting on anyone' : 'No deliverables in the workflow'}
              </span>
            }
          />
          {inWorkflow > 0 && <span className="shrink-0 tabular-nums text-muted-foreground">{inWorkflow} in workflow</span>}
        </div>
      </div>

      {/* What goes out next, and where */}
      <div className="mt-auto flex w-full items-center justify-between gap-3 border-t border-border/60 pt-3">
        <NextPost
          at={pipeline.next_post_at}
          empty={<span className="text-[13px] text-muted-foreground">Nothing scheduled</span>}
        />
        {client.platforms?.length ? <PlatformStack platforms={client.platforms} max={4} size={18} /> : null}
      </div>
    </button>
  )
}
