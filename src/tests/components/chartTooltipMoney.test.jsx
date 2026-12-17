import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

// Money charts (dashboard, Finance) show tooltip values in the Workspace
// currency (ADR 0013): ChartTooltipContent takes a valueFormatter. Charts that
// pass none keep the plain number.

// ResponsiveContainer measures nothing in jsdom; render its children directly.
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal()),
  ResponsiveContainer: ({ children }) => children,
}))

import { ChartContainer, ChartTooltipContent } from '@/components/ui/chart'

const config = { income: { label: 'Income' } }
const payload = [{ name: 'income', dataKey: 'income', value: 125000, payload: {} }]

function renderTooltip(props) {
  return render(
    <ChartContainer config={config}>
      <ChartTooltipContent active payload={payload} hideLabel {...props} />
    </ChartContainer>,
  )
}

describe('chart tooltip values', () => {
  it('formats each value with the valueFormatter given', () => {
    renderTooltip({ valueFormatter: (v) => `$${v / 1000}K` })
    expect(screen.getByText('$125K')).toBeInTheDocument()
    expect(screen.getByText('Income')).toBeInTheDocument()
  })

  it('shows the plain number without one', () => {
    renderTooltip()
    expect(screen.getByText((125000).toLocaleString())).toBeInTheDocument()
  })
})
