import { formatCurrency } from '@/lib/format'
import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import {
  Plus,
  Trash2,
  ArrowUpRight,
  ArrowDownLeft,
  Building2,
  Edit2,
  TrendingUp,
  TrendingDown,
  Scale,
  Hash,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { StatBar, StatCell } from '@/components/ui/stat-bar'
import { Toolbar, ToolbarSearch, TOOLBAR_CONTROL } from '@/components/ui/toolbar'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import StatusBadge from '@/components/StatusBadge'

import { useTransactions, useDeleteTransaction } from '@/api/transactions'
import { useClients } from '@/api/clients'
import { cn } from '@/lib/utils'
import { AddTransactionDialog } from './AddTransactionDialog'
import { InvoiceDialog } from '@/components/invoices/InvoiceDialog'
import { CustomTable } from '@/components/CustomTable'
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from '@/components/ui/empty'

export default function LedgerTab() {
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editingTransaction, setEditingTransaction] = useState(null)
  const [filterMode, setFilterMode] = useState('ALL')
  const [searchTerm, setSearchTerm] = useState('')
  const [invoiceOpen, setInvoiceOpen] = useState(false)
  const [invoicePrefill, setInvoicePrefill] = useState(null)
  const navigate = useNavigate()

  const { data: transactions = [], isLoading } = useTransactions()
  const { mutate: deleteTransaction } = useDeleteTransaction()
  const { data: clientData } = useClients()
  const clients = clientData?.realClients || []
  const internalAccount = clientData?.internalAccount

  // 1. Define Columns configuration
  const columns = [
    {
      header: 'Date',
      width: '140px', // Fixed width for dates
      headerClassName: 'pl-6',
      cellClassName: 'pl-6 text-muted-foreground font-normal text-sm',
      render: (t) => format(new Date(t.date), 'MMM d, yyyy'),
    },
    {
      header: '',
      width: '50px', // Icon column
      render: (t) =>
        t.type === 'INCOME' ? (
          <div className="p-1.5 rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-500/10 w-fit">
            <ArrowDownLeft className="h-3.5 w-3.5" />
          </div>
        ) : (
          <div className="p-1.5 rounded-full bg-rose-100 text-rose-600 dark:bg-rose-500/10 w-fit">
            <ArrowUpRight className="h-3.5 w-3.5" />
          </div>
        ),
    },
    {
      header: 'Description',
      width: '25%', // Flexible percentage
      cellClassName: 'font-medium text-foreground',
      key: 'description',
    },
    {
      header: 'Account',
      width: '20%', // Flexible percentage
      render: (t) =>
        t.client?.is_internal || !t.client_id ? (
          <Badge
            variant="secondary"
            className="bg-primary/5 text-primary border-primary/10 font-medium px-2 py-0.5"
          >
            <Building2 className="mr-1.5 h-3 w-3" /> My Agency
          </Badge>
        ) : (
          <div className="flex items-center gap-2">
            {t.client?.logo_url && (
              <img
                src={t.client.logo_url}
                className="w-4 h-4 rounded-full border border-border shrink-0"
                alt=""
              />
            )}
            <span className="text-sm text-muted-foreground truncate">
              {t.client?.name}
            </span>
          </div>
        ),
    },
    {
      header: 'Category',
      width: '150px',
      render: (t) => (
        <Badge
          variant="secondary"
          className="font-normal text-xs bg-muted/50 text-muted-foreground"
        >
          {t.category}
        </Badge>
      ),
    },
    {
      header: 'Status',
      width: '120px',
      render: (t) => <StatusBadge entity="transaction" status={t.status} />,
    },
    {
      header: 'Amount',
      width: '140px',
      headerClassName: 'text-right pr-6',
      cellClassName: 'text-right pr-6',
      render: (t) => (
        <span
          className={cn(
            'font-medium',
            t.type === 'INCOME' ? 'text-emerald-600' : 'text-foreground',
          )}
        >
          {t.type === 'INCOME' ? '+' : '-'} {formatCurrency(t.amount)}
        </span>
      ),
    },
    {
      header: '',
      width: '80px', // Action buttons
      render: (t) => (
        <div className="flex justify-end gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={(e) => {
              e.stopPropagation()
              setEditingTransaction(t)
              setIsDialogOpen(true)
            }}
            className="opacity-0 group-hover:opacity-100 h-8 w-8 text-muted-foreground"
          >
            <Edit2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={(e) => {
              e.stopPropagation()
              deleteTransaction(t.id)
            }}
            className="opacity-0 group-hover:opacity-100 h-8 w-8 text-muted-foreground hover:text-destructive"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    },
  ]

  // (Filter logic stays the same)
  const filteredData = useMemo(() => {
    let data = transactions

    // 1. Account Filter
    if (filterMode === 'ALL') {
      // Keep as is
    } else if (
      filterMode === 'INTERNAL' ||
      filterMode === internalAccount?.id
    ) {
      // Filter by the internal UUID or null (for legacy data)
      data = data.filter(
        (t) => t.client_id === internalAccount?.id || t.client_id === null,
      )
    } else {
      data = data.filter((t) => t.client_id === filterMode)
    }

    // 2. Search Filter
    if (searchTerm) {
      const lower = searchTerm.toLowerCase()
      data = data.filter(
        (t) =>
          t.description.toLowerCase().includes(lower) ||
          t.category.toLowerCase().includes(lower),
      )
    }

    return data
  }, [transactions, filterMode, searchTerm, internalAccount])

  const kpis = useMemo(() => {
    const income = filteredData
      .filter((t) => t.type === 'INCOME')
      .reduce((sum, t) => sum + (t.amount || 0), 0)
    const expenses = filteredData
      .filter((t) => t.type === 'EXPENSE')
      .reduce((sum, t) => sum + (t.amount || 0), 0)
    return {
      income,
      expenses,
      net: income - expenses,
      count: filteredData.length,
    }
  }, [filteredData])

  return (
    <div className="space-y-4 animate-in fade-in duration-500">
      <Toolbar>
        <ToolbarSearch
          value={searchTerm}
          onChange={setSearchTerm}
          placeholder="Search transactions"
        />
        {/* Client Filter */}
        <Select value={filterMode} onValueChange={setFilterMode}>
          <SelectTrigger size="sm" className={cn(TOOLBAR_CONTROL, 'w-[180px]')}>
            <SelectValue placeholder="Filter View" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Transactions</SelectItem>
            <SelectItem value={internalAccount?.id || 'INTERNAL'}>
              Internal (My Agency)
            </SelectItem>
            {clients.length > 0 && (
              <div className="h-px bg-border my-2 mx-1" />
            )}
            {clients.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Add Button */}
        <Button size="sm" onClick={() => setIsDialogOpen(true)} className="ml-auto">
          <Plus className="size-3.5" /> Record
        </Button>
      </Toolbar>

      {/* KPIs */}
      {!isLoading && transactions.length > 0 && (
        <StatBar>
          <StatCell
            label="Net Profit"
            value={`${kpis.net >= 0 ? '+' : ''}${formatCurrency(kpis.net)}`}
            valueClass={
              kpis.net >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }
            sub="Income minus expenses"
            icon={<Scale className="h-3 w-3 text-primary" />}
          />
          <StatCell
            label="Revenue"
            value={formatCurrency(kpis.income)}
            valueClass="text-emerald-600 dark:text-emerald-400"
            sub="All income entries"
            icon={<TrendingUp className="h-3 w-3 text-emerald-500" />}
            iconBg="bg-emerald-100 dark:bg-emerald-950"
          />
          <StatCell
            label="Expenses"
            value={formatCurrency(kpis.expenses)}
            sub="All expense entries"
            icon={<TrendingDown className="h-3 w-3 text-rose-500" />}
            iconBg="bg-rose-100 dark:bg-rose-950"
          />
          <StatCell
            label="Transactions"
            value={kpis.count}
            sub="Entries in current view"
            icon={<Hash className="h-3 w-3 text-muted-foreground" />}
          />
        </StatBar>
      )}

      {isLoading ? (
        <CustomTable columns={columns} data={[]} isLoading={true} />
      ) : filteredData.length === 0 ? (
        <Empty className="py-20 border border-dashed rounded-2xl bg-muted/5">
          <EmptyContent>
            <div className="text-4xl leading-none select-none mb-2">
              {searchTerm || filterMode !== 'ALL' ? '🔍' : '🧾'}
            </div>
            <EmptyHeader>
              <EmptyTitle className="font-bold text-xl">
                {searchTerm || filterMode !== 'ALL'
                  ? 'No transactions found'
                  : 'No transactions yet'}
              </EmptyTitle>
              <EmptyDescription className="font-normal">
                {searchTerm || filterMode !== 'ALL'
                  ? 'No transactions match your current filters. Try adjusting your search.'
                  : 'Record your first transaction to start tracking agency income and expenses.'}
              </EmptyDescription>
            </EmptyHeader>
            {searchTerm || filterMode !== 'ALL' ? (
              <Button
                variant="link"
                onClick={() => {
                  setSearchTerm('')
                  setFilterMode('ALL')
                }}
                className="text-primary font-medium"
              >
                Clear filters
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsDialogOpen(true)}
              >
                <Plus className="size-4 mr-2" />
                Record Transaction
              </Button>
            )}
          </EmptyContent>
        </Empty>
      ) : (
        <CustomTable columns={columns} data={filteredData} isLoading={false} />
      )}

      <AddTransactionDialog
        open={isDialogOpen}
        onOpenChange={(val) => {
          setIsDialogOpen(val)
          if (!val) setEditingTransaction(null)
        }}
        editingData={editingTransaction}
        onCreateInvoice={(prefill) => {
          setInvoicePrefill(prefill)
          setInvoiceOpen(true)
        }}
      />

      <InvoiceDialog
        open={invoiceOpen}
        onOpenChange={setInvoiceOpen}
        preselectedClientId={invoicePrefill?.clientId || undefined}
        prefill={invoicePrefill}
        onSuccess={() => navigate('/finance/invoices')}
      />
    </div>
  )
}
