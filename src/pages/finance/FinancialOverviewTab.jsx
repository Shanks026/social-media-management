import { formatAxisCurrency, formatCurrency, CURRENCY } from '@/lib/format'
import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  TrendingUp,
  TrendingDown,
  Activity,
  AlertCircle,
  Building2,
  Banknote,
  FileText,
  Lock,
  ArrowRight,
} from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts'
import {
  startOfMonth,
  endOfMonth,
  subMonths,
  format,
  isWithinInterval,
} from 'date-fns'
import { calculatePeriodMetrics, calculateRecurringBurn } from '@/utils/finance'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { StatBar, StatCell } from '@/components/ui/stat-bar'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartLegend,
  ChartLegendContent,
} from '@/components/ui/chart'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Toolbar, TOOLBAR_CONTROL } from '@/components/ui/toolbar'
import { cn } from '@/lib/utils'

// API Hooks
import { useTransactions } from '@/api/transactions'
import { useExpenses } from '@/api/expenses'
import { useInvoices } from '@/api/invoices'
import { useSubscription } from '@/api/useSubscription'

// --- CHART CONFIGURATION ---
const chartConfig = {
  income: {
    label: 'Revenue',
    color: 'hsl(var(--chart-2))', // Emerald
  },
  expenses: {
    label: 'Expenses',
    color: 'hsl(var(--chart-5))', // Rose
  },
}

export default function OverviewPage() {
  const { data: subscription } = useSubscription()
  const isAccrualLocked = subscription && !subscription.finance_accrual
  const navigate = useNavigate()

  const [accountingMethod, setAccountingMethod] = useState('CASH') // CASH, ACCRUAL
  const [chartRange, setChartRange] = useState('3M') // 3M, 6M, 12M

  const { data: transactions = [], isLoading: loadingTx } = useTransactions({})
  const { data: expenses = [], isLoading: loadingExp } = useExpenses({})

  // Invoice data for pending KPI (agency-wide)
  const { data: invoices = [] } = useInvoices({})

  const outstandingInvoiceTotal = useMemo(() => {
    return invoices
      .filter((inv) => inv.status === 'SENT' || inv.status === 'OVERDUE')
      .reduce((sum, inv) => sum + (inv.total || 0), 0)
  }, [invoices])

  const dashboardData = useMemo(() => {
    if (loadingTx || loadingExp) return null

    const today = new Date()
    const currentMonthStart = startOfMonth(today)
    const currentMonthEnd = endOfMonth(today)

    // --- Calculate Current Month Metrics via Utility ---
    const metrics = calculatePeriodMetrics({
      transactions,
      expenses,
      invoices,
      periodStart: currentMonthStart,
      periodEnd: currentMonthEnd,
      method: accountingMethod,
    })

    const {
      revenue: displayedRevenue,
      expense: totalMonthExpense,
      profit: netProfit,
      margin,
      pending: pendingIncome,
      overdue: overdueIncome,
    } = metrics

    // --- 5. Prepare Historical Chart Data ---
    const chartData = []

    // Pre-collect linked invoice IDs (those with PAID transactions)
    const linkedInvoiceIds = new Set()
    transactions.forEach((t) => {
      if (t.invoice_id && t.status === 'PAID') {
        linkedInvoiceIds.add(t.invoice_id)
      }
    })

    const rangeMonths = parseInt(chartRange.replace('M', ''))
    for (let i = rangeMonths - 1; i >= 0; i--) {
      const date = subMonths(today, i)
      const monthStart = startOfMonth(date)
      const monthEnd = endOfMonth(date)
      const monthLabel = format(date, 'MMM')

      let incomeAccrual = 0
      let incomeCash = 0
      let oneOffExpense = 0

      transactions.forEach((t) => {
        const tDate = new Date(t.date)
        if (isWithinInterval(tDate, { start: monthStart, end: monthEnd })) {
          const amt = parseFloat(t.amount)
          if (t.type === 'INCOME') {
            incomeAccrual += amt
            if (t.status === 'PAID') incomeCash += amt
          }
          if (t.type === 'EXPENSE') oneOffExpense += amt
        }
      })

      // In ACCRUAL mode, also include SENT/OVERDUE invoice amounts
      if (accountingMethod === 'ACCRUAL') {
        invoices.forEach((inv) => {
          if (
            (inv.status === 'SENT' || inv.status === 'OVERDUE') &&
            !linkedInvoiceIds.has(inv.id)
          ) {
            const invDate = new Date(inv.issue_date)
            if (
              isWithinInterval(invDate, { start: monthStart, end: monthEnd })
            ) {
              incomeAccrual += parseFloat(inv.total) || 0
            }
          }
        })
      }

      const historicalRecurring = calculateRecurringBurn(expenses, monthEnd)

      chartData.push({
        month: monthLabel,
        income: accountingMethod === 'CASH' ? incomeCash : incomeAccrual,
        expenses: oneOffExpense + historicalRecurring,
      })
    }

    return {
      displayedRevenue,
      totalMonthExpense,
      netProfit,
      margin,
      pendingIncome,
      overdueIncome,
      chartData,
      filteredTransactions: transactions,
    }
  }, [
    expenses,
    invoices,
    loadingTx,
    loadingExp,
    accountingMethod,
    chartRange,
    transactions,
  ])

  if (!dashboardData) return <DashboardSkeleton />

  return (
    <div className="space-y-4 animate-in fade-in duration-500">
      {/* --- HEADER ACTIONS --- */}
      <Toolbar className="justify-between">
        <span className="text-base font-semibold tracking-tight">
          Performance Metrics
        </span>

        {/* CASH vs ACCRUAL */}
        <Select value={accountingMethod} onValueChange={setAccountingMethod}>
          <SelectTrigger size="sm" className={cn(TOOLBAR_CONTROL, 'w-[140px]')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="CASH">
              <Banknote className="size-3.5" />
              Cash
            </SelectItem>
            <SelectItem value="ACCRUAL" disabled={isAccrualLocked}>
              <FileText className="size-3.5" />
              Accrual
              {isAccrualLocked && (
                <Lock className="size-3 text-muted-foreground" />
              )}
            </SelectItem>
          </SelectContent>
        </Select>
      </Toolbar>

      {/* --- KPI STAT BAR --- */}
      <StatBar>
        <StatCell
          label={accountingMethod === 'CASH' ? 'Net Profit (Cash)' : 'Net Profit (Accrual)'}
          value={`${dashboardData.netProfit > 0 ? '+' : ''}${formatCurrency(dashboardData.netProfit)}`}
          valueClass={dashboardData.netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}
          sub={`${dashboardData.margin.toFixed(1)}% margin`}
          icon={<Activity className="h-3 w-3 text-primary" />}
        />
        <StatCell
          label={accountingMethod === 'CASH' ? 'Cash Inflow (Mo)' : 'Invoiced (Mo)'}
          value={formatCurrency(dashboardData.displayedRevenue)}
          sub={accountingMethod === 'CASH' ? 'Received this month' : 'Billed this month'}
          icon={<TrendingUp className="h-3 w-3 text-emerald-500" />}
          iconBg="bg-emerald-100 dark:bg-emerald-950"
        />
        <StatCell
          label="Expenses (Mo)"
          value={formatCurrency(dashboardData.totalMonthExpense)}
          sub="Subscriptions + One-offs"
          icon={<TrendingDown className="h-3 w-3 text-rose-500" />}
          iconBg="bg-rose-100 dark:bg-rose-950"
        />
        <StatCell
          label="Pending Invoices"
          value={formatCurrency(
            dashboardData.pendingIncome +
              dashboardData.overdueIncome +
              outstandingInvoiceTotal,
          )}
          valueClass="text-amber-700 dark:text-amber-500"
          sub={
            dashboardData.overdueIncome > 0
              ? `Incl. ${formatCurrency(dashboardData.overdueIncome)} overdue`
              : 'Unpaid invoices'
          }
          icon={<AlertCircle className="h-3 w-3 text-amber-600 dark:text-amber-500" />}
          iconBg="bg-amber-100 dark:bg-amber-950"
          className="bg-amber-50/50 dark:bg-amber-950/20"
        />
      </StatBar>

      {/* --- TREND & LIST GRID --- */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* CHART */}
        <Card className="lg:col-span-2 rounded-2xl border-border/50 shadow-sm flex flex-col h-[400px] bg-card/50 dark:bg-card/20">
          <CardHeader className="pb-2 shrink-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <CardTitle className="text-base font-semibold tracking-tight text-foreground">
                  Profitability Trend
                </CardTitle>
                <p className="text-sm text-muted-foreground font-normal">
                  {accountingMethod === 'CASH'
                    ? 'Cash Collected'
                    : 'Total Invoiced'}{' '}
                  vs Expenses (Last {chartRange.replace('M', ' ')} Months)
                </p>
              </div>
              <Select value={chartRange} onValueChange={setChartRange}>
                <SelectTrigger size="sm" className={cn(TOOLBAR_CONTROL, 'w-[110px]')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="3M">3 months</SelectItem>
                  <SelectItem value="6M">6 months</SelectItem>
                  <SelectItem value="12M">12 months</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent className="flex-1 min-h-0">
            <ChartContainer config={chartConfig} className="w-full h-full">
              <BarChart
                accessibilityLayer
                data={dashboardData.chartData}
                margin={{ top: 10, left: -20, right: 10 }}
              >
                <CartesianGrid
                  vertical={false}
                  className="stroke-border"
                  strokeDasharray="3 3"
                />
                <XAxis
                  dataKey="month"
                  tickLine={false}
                  tickMargin={10}
                  axisLine={false}
                  className="text-muted-foreground text-[10px]"
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tickMargin={10}
                  fontSize={10}
                  className="text-muted-foreground"
                  allowDecimals={false}
                  // With no data the max is 0; give the axis a sensible ceiling
                  // instead of recharts' 0–4 default.
                  domain={[0, (dataMax) => (dataMax > 0 ? dataMax : 1000)]}
                  tickFormatter={(value) =>
                    formatAxisCurrency(value, CURRENCY.SYMBOL)
                  }
                />
                <ChartTooltip
                  cursor={false}
                  content={<ChartTooltipContent indicator="dashed" />}
                />
                <ChartLegend
                  content={<ChartLegendContent />}
                  className="text-foreground text-[10px]"
                />
                <Bar dataKey="income" fill="#10b981" radius={4} barSize={20} />
                <Bar
                  dataKey="expenses"
                  fill="#f43f5e"
                  radius={4}
                  barSize={20}
                />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        {/* SIDE PANEL — Pending Invoices */}
        <Card className="rounded-xl bg-card/50 dark:bg-card/20 border-border/50 shadow-sm gap-0 flex flex-col">
          <CardHeader className="px-6 shrink-0">
            <div className="flex items-center gap-3">
              <div>
                <CardTitle className="text-base font-semibold tracking-tight text-foreground">
                  Pending Invoices
                </CardTitle>
                <p className="text-sm text-muted-foreground font-normal">
                  Currently awaiting collection
                </p>
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex-1 overflow-auto px-6 custom-scrollbar">
            <div className="space-y-0">
              {(() => {
                // Outstanding invoices (SENT or OVERDUE)
                const outstandingInvoices = invoices.filter(
                  (inv) => inv.status === 'SENT' || inv.status === 'OVERDUE',
                )
                // IDs of invoices already covered above
                const coveredInvoiceIds = new Set(
                  outstandingInvoices.map((inv) => inv.id),
                )
                // Pending income transactions not linked to an outstanding invoice
                const pendingTxs = dashboardData.filteredTransactions.filter(
                  (t) =>
                    t.status === 'PENDING' &&
                    t.type === 'INCOME' &&
                    !coveredInvoiceIds.has(t.invoice_id),
                )

                const hasItems =
                  outstandingInvoices.length > 0 || pendingTxs.length > 0

                if (!hasItems) {
                  return (
                    <div className="flex-1 flex flex-col items-center justify-center text-center py-12 gap-2">
                      <div className="h-10 w-10 border border-dashed rounded-full flex items-center justify-center text-muted-foreground mb-1">
                        <TrendingUp className="h-4 w-4" />
                      </div>
                      <p className="text-sm font-medium text-foreground">
                        All clear
                      </p>
                      <p className="text-xs text-muted-foreground">
                        No pending payments found.
                      </p>
                    </div>
                  )
                }

                // Combine: invoices first (sorted by due_date desc), then standalone transactions
                const invoiceItems = [...outstandingInvoices].sort(
                  (a, b) =>
                    new Date(b.due_date ?? b.issue_date) -
                    new Date(a.due_date ?? a.issue_date),
                )
                const txItems = [...pendingTxs].sort(
                  (a, b) => new Date(b.date) - new Date(a.date),
                )

                const combined = [...invoiceItems, ...txItems]
                const visible = combined.slice(0, 4)
                const remaining = combined.length - visible.length

                return (
                  <>
                    {visible.map((item) => {
                  const isInvoice = 'invoice_number' in item
                  const client = item.client
                  const amount = isInvoice ? item.total : item.amount
                  const dateVal = isInvoice
                    ? (item.due_date ?? item.issue_date)
                    : item.date
                  const label = isInvoice
                    ? `Invoice #${item.invoice_number}`
                    : item.description
                  const isOverdue = isInvoice && item.status === 'OVERDUE'

                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between py-3 px-1 border-b last:border-0"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="shrink-0">
                          {client?.is_internal || !item.client_id ? (
                            <div className="w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center border border-primary/5">
                              <Building2 className="h-3.5 w-3.5 text-primary" />
                            </div>
                          ) : client?.logo_url ? (
                            <img
                              src={client.logo_url}
                              className="w-7 h-7 rounded-full object-cover border border-border"
                              alt=""
                            />
                          ) : (
                            <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center text-xs font-medium text-muted-foreground">
                              {client?.name?.charAt(0) || 'C'}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">
                            {client?.is_internal || !item.client_id
                              ? 'My Agency'
                              : client?.name}
                          </p>
                          <p className="text-sm text-muted-foreground truncate">
                            {label}
                          </p>
                        </div>
                      </div>
                      <div className="text-right pl-3 shrink-0">
                        <p className="text-base font-semibold text-foreground">
                          {formatCurrency(amount)}
                        </p>
                        <p
                          className={`text-[10px] ${isOverdue ? 'text-rose-500 font-medium' : 'text-muted-foreground'}`}
                        >
                          {isOverdue
                            ? 'Overdue'
                            : `Due ${format(new Date(dateVal), 'MMM d')}`}
                        </p>
                      </div>
                    </div>
                  )
                    })}
                    {remaining > 0 && (
                      <button
                        type="button"
                        onClick={() => navigate('/finance/invoices')}
                        className="w-full flex items-center justify-center gap-1 py-3 text-sm font-medium text-primary hover:underline"
                      >
                        +{remaining} more
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </>
                )
              })()}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-8 w-[140px]" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-32 rounded-2xl" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Skeleton className="lg:col-span-2 h-[400px] rounded-2xl" />
        <Skeleton className="h-[400px] rounded-2xl" />
      </div>
    </div>
  )
}
