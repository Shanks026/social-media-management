import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CircleCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { ClientLogo } from '@/components/ClientLogo'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { useAuth } from '@/context/AuthContext'
import { useGlobalPosts } from '@/api/useGlobalPosts'
import { useInvoices } from '@/api/invoices'
import { useMyTasks } from '@/api/tasks'
import { useProposals } from '@/api/proposals'
import { useProspects } from '@/api/prospects'
import { useVocabularies } from '@/api/vocabularies'
import { useWorkspaceMoney } from '@/api/useWorkspaceMoney'
import { formatDate } from '@/lib/format'
import DashboardSection from './DashboardSection'
import { adminAttention, memberAttention } from './attention'

const SHOWN = 8

function AttentionList({ items, reads, className }) {
  const { formatCurrency } = useWorkspaceMoney()
  const [expanded, setExpanded] = useState(false)
  const visible = expanded ? items : items.slice(0, SHOWN)

  return (
    <DashboardSection
      title="Needs attention"
      count={items.length}
      isLoading={reads.some((r) => r.isLoading)}
      error={reads.find((r) => r.error)?.error}
      className={className}
    >
      {items.length === 0 ? (
        <Empty size="sm">
          <EmptyMedia variant="icon"><CircleCheck /></EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>You&apos;re all caught up</EmptyTitle>
            <EmptyDescription>Late work and anything waiting on you shows here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="divide-y">
          {visible.map((item) => (
            <li key={item.id}>
              <Link to={item.to} className="flex h-10 items-center gap-3 px-3 text-[13px] hover:bg-muted/40">
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{item.title}</span>
                {item.amount != null && <span className="shrink-0 tabular-nums">{formatCurrency(item.amount)}</span>}
                {item.client?.name && (
                  <span className="hidden w-36 min-w-0 shrink-0 items-center gap-1.5 text-muted-foreground md:flex">
                    <ClientLogo client={item.client} size="size-4" />
                    <span className="truncate">{item.client.name}</span>
                  </span>
                )}
                <span className="flex shrink-0 sm:w-44">
                  <Badge tone={item.tone} dot size="sm">{item.reason}</Badge>
                </span>
                <span className="hidden w-20 shrink-0 text-right text-muted-foreground tabular-nums sm:block">
                  {item.date ? formatDate(item.date) : null}
                </span>
              </Link>
            </li>
          ))}
          {items.length > SHOWN && (
            <li>
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="h-9 w-full px-3 text-left text-[13px] text-muted-foreground hover:bg-muted/40 hover:text-foreground"
              >
                {expanded ? 'Show less' : `Show all ${items.length}`}
              </button>
            </li>
          )}
        </ul>
      )}
    </DashboardSection>
  )
}

export function AdminAttention({ className }) {
  const { user } = useAuth()
  const posts = useGlobalPosts()
  const tasks = useMyTasks()
  const invoices = useInvoices()
  const proposals = useProposals()
  const prospects = useProspects()
  const vocabularies = useVocabularies()

  const items = adminAttention({
    posts: posts.data ?? [],
    tasks: tasks.data ?? [],
    invoices: invoices.data ?? [],
    proposals: proposals.data ?? [],
    prospects: prospects.data ?? [],
    vocabularies: vocabularies.data,
    userId: user?.id,
  })
  return <AttentionList items={items} reads={[posts, tasks, invoices, proposals, prospects, vocabularies]} className={className} />
}

export function MemberAttention({ className }) {
  const { user } = useAuth()
  const posts = useGlobalPosts()
  const tasks = useMyTasks()

  const items = memberAttention({ posts: posts.data ?? [], tasks: tasks.data ?? [], userId: user?.id })
  return <AttentionList items={items} reads={[posts, tasks]} className={className} />
}
