import { useWorkspaceMoney } from '@/api/useWorkspaceMoney'
import { useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import { Building2, FileText, ArrowUpRight } from 'lucide-react'
import { useInvoices } from '@/api/invoices'

// UI Components
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import StatusBadge from '@/components/StatusBadge'
import { CustomTable } from '@/components/CustomTable'
import { Empty, EmptyHeader, EmptyTitle, EmptyMedia } from '@/components/ui/empty'
import { ClientLogo } from '@/components/ClientLogo'

export default function DashboardInvoiceTable() {
  const navigate = useNavigate()
  const { formatCurrency } = useWorkspaceMoney()
  const { data: invoices = [], isLoading: isLoadingInvoices } = useInvoices()

  // Invoices arrive with their client joined (useInvoices).
  const tableData = [...invoices]
    .sort((a, b) => new Date(b.issue_date) - new Date(a.issue_date))
    .slice(0, 5) // Show top 5 most recent

  const columns = [
    {
      header: 'Invoice #',
      width: '20%',
      
      cellClassName: 'font-medium',
      render: (inv) => (
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-muted-foreground" />
          <span className="truncate">{inv.invoice_number}</span>
        </div>
      ),
    },
    {
      header: 'Client',
      width: '30%',
      render: (inv) =>
        inv.client && !inv.client.is_internal ? (
          <div className="flex items-center gap-2">
            <ClientLogo client={inv.client} size="size-5" />
            <span className="text-sm truncate">{inv.client.name}</span>
          </div>
        ) : (
          <Badge
            variant="secondary"
            className="bg-primary/5 text-primary border-primary/10"
          >
            <Building2 className="mr-1 h-3 w-3" /> My Agency
          </Badge>
        ),
    },
    {
      header: 'Issue Date',
      width: '20%',
      render: (inv) => format(new Date(inv.issue_date), 'MMM d, yyyy'),
    },
    {
      header: 'Amount',
      width: '15%',
      render: (inv) => (
        <span className="font-semibold">{formatCurrency(inv.total)}</span>
      ),
    },
    {
      header: 'Status',
      width: '15%',
      headerClassName: 'text-right',
      cellClassName: 'text-right',
      render: (inv) => (
        <div className="flex justify-end">
          <StatusBadge entity="invoice" status={inv.status} />
        </div>
      ),
    },
  ]

  return (
    <Card className="rounded-2xl border-none shadow-sm flex flex-col h-full bg-card/50 dark:bg-card/30 ring-1 ring-border/50">
      <CardHeader className="pb-2 shrink-0 flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-lg font-medium tracking-normal text-foreground bricolage">
            Recent Invoices
          </CardTitle>
          <p className="text-sm text-muted-foreground font-normal">
            Latest billed items across all clients
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="h-8 text-xs font-medium"
          onClick={() => navigate('/finance/overview?tab=invoices')}
        >
          View All <ArrowUpRight className="ml-1 h-3 w-3" />
        </Button>
      </CardHeader>
      <CardContent className="flex-1 overflow-hidden px-6 rounded-b-2xl">
        {!isLoadingInvoices && tableData.length === 0 ? (
          <Empty size="sm">
            <EmptyMedia variant="icon">
              <FileText />
            </EmptyMedia>
            <EmptyHeader>
              <EmptyTitle>No recent invoices</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <CustomTable
            columns={columns}
            data={tableData}
            isLoading={isLoadingInvoices}
            onRowClick={(row) =>
              navigate(`/finance/overview?tab=invoices&invoiceId=${row.id}`)
            }
          />
        )}
      </CardContent>
    </Card>
  )
}
