import { describe, it, expect } from 'vitest'
import { isValidElement } from 'react'
import InvoicePDF from '@/components/InvoicePDF'
import ProposalPDF from '@/components/proposals/ProposalPDF'
import ClientReportPDF from '@/components/reports/ClientReportPDF'
import CampaignReportPDF from '@/components/campaigns/CampaignReportPDF'

// Every PDF writes the Workspace currency's code before the amount (#296,
// ADR 0013), whatever the currency, so no amount prints with a missing glyph.
// The documents are plain function components: calling one returns its
// react-pdf tree, whose text we collect without rendering a PDF.
function textOf(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  if (!isValidElement(node)) return ''
  return textOf(node.props.children)
}

// Intl separates the code from the amount with a no-break space: read any space as one.
const normalise = (text) => text.replace(/\s/g, ' ')

const USD = { currency: 'USD', locale: 'en-US' }
const INR = { currency: 'INR', locale: 'en-IN' }

// Each PDF with 123456 as its headline amount.
const DOCUMENTS = {
  Invoice: (money) =>
    InvoicePDF({
      invoice: {
        invoice_number: 'INV-1',
        client: { name: 'Acme' },
        items: [{ description: 'Retainer', quantity: 1, unit_price: 123456 }],
        total: 123456,
      },
      money,
    }),
  Proposal: (money) =>
    ProposalPDF({ proposal: { title: 'Retainer', line_items: [{ description: 'Retainer', amount: 123456 }] }, money }),
  'Client report': (money) =>
    ClientReportPDF({ report: { client: { name: 'Acme' }, finance: { billed: 123456 } }, agencyName: 'Agency', money }),
  'Campaign report': (money) =>
    CampaignReportPDF({
      campaign: { name: 'Spring launch', status: 'ACTIVE', start_date: '2026-03-01', end_date: '2026-03-31' },
      analytics: { total_posts: 0, published_posts: 0, on_time_posts: 0, platform_distribution: {}, budget: 123456, total_invoiced: 0 },
      money,
    }),
}

describe.each(Object.entries(DOCUMENTS))('%s PDF', (_, build) => {
  it('writes amounts in a USD workspace as "USD 123,456"', () => {
    const text = normalise(textOf(build(USD)))
    expect(text).toMatch(/USD 123,456/)
    expect(text).not.toMatch(/INR|₹/)
  })

  it('writes amounts in an INR workspace with Indian grouping, "INR 1,23,456"', () => {
    const text = normalise(textOf(build(INR)))
    expect(text).toMatch(/INR 1,23,456/)
    expect(text).not.toMatch(/USD|\$/)
  })
})

describe('PDF and invoice email paths', () => {
  it('take the currency from their caller, never a hardcoded one', () => {
    // Through Vite: no file system access in jsdom.
    const sources = import.meta.glob(
      [
        '/src/components/InvoicePDF.jsx',
        '/src/components/HTMLInvoicePreview.jsx',
        '/src/components/proposals/ProposalPDF.jsx',
        '/src/components/reports/ClientReportPDF.jsx',
        '/src/components/campaigns/CampaignReportPDF.jsx',
        '/src/utils/download*PDF.jsx',
        '/src/lib/pdf/**/*.{js,jsx}',
      ],
      { query: '?raw', import: 'default', eager: true },
    )
    const offenders = Object.entries(sources)
      .filter(([, text]) => /DEFAULT_MONEY|'INR'|"INR"|₹/.test(text))
      .map(([path]) => path)
    expect(Object.keys(sources).length).toBeGreaterThan(10)
    expect(offenders).toEqual([])
  })
})
