import { describe, it, expect } from 'vitest'
import { isValidElement } from 'react'
import InvoicePDF from '@/components/InvoicePDF'
import ProposalPDF from '@/components/proposals/ProposalPDF'
import ClientReportPDF from '@/components/reports/ClientReportPDF'
import CalendarReportPDF from '@/pages/calendar/CalendarReportPDF'
import CampaignReportPDF from '@/components/campaigns/CampaignReportPDF'
import { PoweredBy, showPoweredBy } from '@/lib/pdf'
import { DEFAULT_MONEY } from '@/lib/format'

// The documents are plain function components, so calling one returns its
// react-pdf element tree without rendering a PDF.
function countPoweredBy(node) {
  if (Array.isArray(node)) return node.reduce((n, child) => n + countPoweredBy(child), 0)
  if (!isValidElement(node)) return 0
  return (node.type === PoweredBy ? 1 : 0) + countPoweredBy(node.props.children)
}

const VELOCITY = { agency_name: 'Agency', branding_powered_by: true, basic_whitelabel_enabled: true }
const QUANTUM = { agency_name: 'Agency', branding_powered_by: false, full_whitelabel_enabled: true }

// Each PDF as its download helper builds it, for an agency on a given plan.
const DOCUMENTS = {
  Invoice: (agency) =>
    InvoicePDF({ invoice: { invoice_number: 'INV-1', items: [], client: { name: 'Acme' } }, agency, money: DEFAULT_MONEY }),
  Proposal: (agency) => ProposalPDF({ proposal: { title: 'Retainer', line_items: [] }, agency, money: DEFAULT_MONEY }),
  'Client report': (agency) =>
    ClientReportPDF({ report: { client: { name: 'Acme' } }, agencyName: 'Agency', money: DEFAULT_MONEY, poweredBy: showPoweredBy(agency) }),
  'Calendar report': (agency) =>
    CalendarReportPDF({
      reportData: { days: [], summary: { total: 0, byStatus: {}, byPlatform: {} } },
      period: 'December 2026',
      poweredBy: showPoweredBy(agency),
    }),
  'Campaign report': (agency) =>
    CampaignReportPDF({
      campaign: { name: 'Spring launch', status: 'ACTIVE', start_date: '2026-03-01', end_date: '2026-03-31' },
      analytics: { total_posts: 0, published_posts: 0, on_time_posts: 0, platform_distribution: {}, budget: null, total_invoiced: 0 },
      money: DEFAULT_MONEY,
      poweredBy: showPoweredBy(agency),
    }),
}

describe('showPoweredBy', () => {
  it('follows branding_powered_by, on when the flag is missing', () => {
    expect(showPoweredBy({ branding_powered_by: true })).toBe(true)
    expect(showPoweredBy({ branding_powered_by: false })).toBe(false)
    expect(showPoweredBy({})).toBe(true)
    expect(showPoweredBy(undefined)).toBe(true)
  })
})

describe.each(Object.entries(DOCUMENTS))('%s PDF', (_, build) => {
  it('says Powered by Tercero once on a plan with the flag on', () => {
    expect(countPoweredBy(build(VELOCITY))).toBe(1)
  })

  it('carries no Tercero line on Quantum', () => {
    expect(countPoweredBy(build(QUANTUM))).toBe(0)
  })
})
