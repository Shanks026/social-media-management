import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})

// No PDF is drawn: the email's payload is what this test reads.
vi.mock('@/lib/pdf', async (importOriginal) => ({
  ...(await importOriginal()),
  pdfFileName: (kind, name) => `${kind}-${name}.pdf`,
  renderPdf: async () => new Blob(['%PDF'], { type: 'application/pdf' }),
  resolvePdfImage: async (url) => url ?? null,
  saveBlob: () => {},
  terceroMark: async () => null,
}))

import { __stub as sb } from '@/lib/supabase'
import { emailInvoicePDF } from '@/utils/downloadInvoicePDF'

const INVOICE = { invoice_number: 'INV-1', total: 123456, client: { name: 'Acme' }, items: [] }

// The total the send-invoice-email edge function prints in the email body.
async function emailedTotal(money) {
  await emailInvoicePDF(INVOICE, {}, money, { recipientEmail: 'client@acme.test', agencyUserId: 'owner-uid' })
  const call = sb.calls.find((c) => c.fn === 'send-invoice-email')
  return call.args.body.total_formatted.replace(/\s/g, ' ')
}

describe('the invoice email total (#296)', () => {
  beforeEach(() => sb.calls.splice(0))

  it('is in the workspace currency with its symbol', async () => {
    expect(await emailedTotal({ currency: 'USD', locale: 'en-US' })).toBe('$123,456')
  })

  it('reads ₹1,23,456 in an INR workspace', async () => {
    expect(await emailedTotal({ currency: 'INR', locale: 'en-IN' })).toBe('₹1,23,456')
  })
})
