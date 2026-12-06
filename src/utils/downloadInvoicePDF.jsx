import { formatCurrency } from '@/lib/format'
import InvoicePDF from '@/components/InvoicePDF'
import { supabase } from '@/lib/supabase'
import { pdfFileName, renderPdf, resolvePdfImage, saveBlob, terceroMark } from '@/lib/pdf'

/** The invoice's file name, for the download and the email attachment. */
const invoiceFileName = (invoice) => pdfFileName('Invoice', invoice.invoice_number)

/**
 * Generate an invoice PDF and return it as a Blob.
 * Shared by the download flow and the email flow so both produce an identical PDF.
 *
 * @param {object}  invoice  – Full invoice object with .client, .items, etc.
 * @param {object}  agency   – Agency settings (agency_name, logo_url, email, …)
 * @param {object}  money    – { currency, locale }, from useWorkspaceMoney()
 * @returns {Promise<Blob>}
 */
export async function generateInvoicePDFBlob(invoice, agency = {}, money) {
  // Ignite (no whitelabel) needs TerceroLand in the header/footer.
  // Quantum (full_whitelabel) needs neither.
  let terceroLogoDataUrl = null
  if (!agency.full_whitelabel_enabled) {
    terceroLogoDataUrl = await terceroMark()
  }

  // react-pdf cannot render SVG <Image>. Rasterize any SVG agency assets first.
  const [signature_url, logo_url, logo_horizontal_url] = await Promise.all([
    resolvePdfImage(agency.signature_url, 200),
    resolvePdfImage(agency.logo_url, 132),
    resolvePdfImage(agency.logo_horizontal_url, 132),
  ])

  const resolvedAgency = { ...agency, signature_url, logo_url, logo_horizontal_url }

  return renderPdf(
    <InvoicePDF invoice={invoice} agency={resolvedAgency} money={money} terceroLogoDataUrl={terceroLogoDataUrl} />,
  )
}

/**
 * Generate and download an invoice PDF.
 *
 * @param {object}  invoice  – Full invoice object with .client, .items, etc.
 * @param {object}  agency   – Agency settings (agency_name, logo_url, email, …)
 * @param {object}  money    – { currency, locale }, from useWorkspaceMoney()
 * @returns {Promise<void>}
 */
export async function downloadInvoicePDF(invoice, agency = {}, money) {
  saveBlob(await generateInvoicePDFBlob(invoice, agency, money), invoiceFileName(invoice))
}

/** Read a Blob into a bare base64 string (no `data:` prefix). */
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

/**
 * Generate the invoice PDF and email it to the client (as an attachment) via
 * the `send-invoice-email` edge function.
 *
 * @param {object} invoice        – Full invoice object with .client, .items, .total …
 * @param {object} agency         – Agency settings (branding + address)
 * @param {object} money          – { currency, locale }, from useWorkspaceMoney()
 * @param {object} opts
 * @param {string} opts.recipientEmail
 * @param {string} [opts.recipientName]
 * @param {string} opts.agencyUserId – workspaceUserId, for branding lookup
 * @returns {Promise<object>} the edge function response
 */
export async function emailInvoicePDF(invoice, agency = {}, money, opts = {}) {
  const { recipientEmail, recipientName, agencyUserId } = opts
  if (!recipientEmail) throw new Error('The client has no email address on file.')

  const blob = await generateInvoicePDFBlob(invoice, agency, money)
  const pdf_base64 = await blobToBase64(blob)

  // The PDF writes the currency code; the email body uses the symbol (#296).
  const totalFormatted = formatCurrency(invoice.total, money)

  const { data, error } = await supabase.functions.invoke('send-invoice-email', {
    body: {
      recipient_email: recipientEmail,
      recipient_name: recipientName || invoice.client?.name || null,
      agency_user_id: agencyUserId,
      invoice_number: invoice.invoice_number,
      total_formatted: totalFormatted,
      due_date: invoice.due_date || null,
      notes: invoice.notes || null,
      pdf_base64,
      filename: invoiceFileName(invoice),
    },
  })

  if (error) throw error
  return data
}
