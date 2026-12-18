import { Link } from 'react-router-dom'
import { format, parseISO } from 'date-fns'
import { Receipt } from 'lucide-react'
import { ClientLogo } from '@/components/ClientLogo'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { useInvoices } from '@/api/invoices'
import { useWorkspaceMoney } from '@/api/useWorkspaceMoney'
import { cn } from '@/lib/utils'
import DashboardSection from './DashboardSection'
import { isInvoiceOverdue, unpaidInvoices } from './attention'

const SHOWN = 6

/** Owner and Admin: sent invoices still to be paid, the soonest due first. */
export default function UnpaidInvoices({ className }) {
  const { formatCurrency } = useWorkspaceMoney()
  const { data, isLoading, error } = useInvoices()
  const unpaid = unpaidInvoices(data ?? [])

  return (
    <DashboardSection
      title="Unpaid invoices"
      count={unpaid.length}
      to="/finance/invoices"
      isLoading={isLoading}
      error={error}
      className={className}
    >
      {unpaid.length === 0 ? (
        <Empty size="sm">
          <EmptyMedia variant="icon"><Receipt /></EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>No unpaid invoices</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="divide-y">
          {unpaid.slice(0, SHOWN).map((invoice) => (
            <li key={invoice.id}>
              <Link to="/finance/invoices" className="flex h-10 items-center gap-2 px-3 text-[13px] hover:bg-muted/40">
                <ClientLogo client={invoice.client} size="size-5" />
                <span className="min-w-0 flex-1 truncate text-foreground">{invoice.client?.name ?? invoice.invoice_number}</span>
                {invoice.due_date && (
                  <span className={cn('shrink-0 text-xs', isInvoiceOverdue(invoice) ? 'text-destructive' : 'text-muted-foreground')}>
                    Due {format(parseISO(invoice.due_date), 'd MMM')}
                  </span>
                )}
                <span className="shrink-0 font-medium tabular-nums">{formatCurrency(invoice.total)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </DashboardSection>
  )
}
