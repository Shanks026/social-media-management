import { useMemo } from 'react'
import { endOfMonth, format, startOfMonth, subMonths } from 'date-fns'
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart'
import { useExpenses } from '@/api/expenses'
import { useTransactions } from '@/api/transactions'
import { useWorkspaceMoney } from '@/api/useWorkspaceMoney'
import { calculatePeriodMetrics } from '@/utils/finance'
import DashboardSection from './DashboardSection'

const MONTHS = 6
const CONFIG = {
  received: { label: 'Received', color: '#10b981' },
  spent: { label: 'Spent', color: '#94a3b8' },
}

/** Owner and Admin: cash received and spent, month by month. */
export default function MoneyChart({ className }) {
  const { formatCurrency, formatAxisCurrency } = useWorkspaceMoney()
  const transactions = useTransactions()
  const expenses = useExpenses()

  // Memoized: a new array on every render restarts the bars' animation.
  const data = useMemo(() => {
    const now = new Date()
    return Array.from({ length: MONTHS }, (_, i) => {
      const month = subMonths(now, MONTHS - 1 - i)
      const { revenue, expense } = calculatePeriodMetrics({
        transactions: transactions.data ?? [],
        expenses: expenses.data ?? [],
        periodStart: startOfMonth(month),
        periodEnd: endOfMonth(month),
        method: 'CASH',
      })
      return { month: format(month, 'MMM'), received: revenue, spent: expense }
    })
  }, [transactions.data, expenses.data])

  return (
    <DashboardSection
      title="Money in and out"
      to="/finance/overview"
      linkLabel="Finance"
      isLoading={transactions.isLoading || expenses.isLoading}
      error={transactions.error ?? expenses.error}
      className={className}
    >
      <ChartContainer config={CONFIG} className="aspect-auto h-60 w-full p-3">
        <BarChart accessibilityLayer data={data} barGap={2}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis tickLine={false} axisLine={false} width={48} allowDecimals={false} tickFormatter={formatAxisCurrency} />
          <ChartTooltip cursor={false} content={<ChartTooltipContent valueFormatter={formatCurrency} />} />
          <ChartLegend content={<ChartLegendContent />} />
          <Bar dataKey="received" fill="var(--color-received)" radius={3} maxBarSize={18} />
          <Bar dataKey="spent" fill="var(--color-spent)" radius={3} maxBarSize={18} />
        </BarChart>
      </ChartContainer>
    </DashboardSection>
  )
}
