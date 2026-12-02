import ClientReportPDF from '@/components/reports/ClientReportPDF'
import { downloadPdf, pdfFileName, resolvePdfImage } from '@/lib/pdf'

/**
 * Generate and download a per-client report PDF.
 *
 * @param {object} report   – payload from get_client_report RPC
 * @param {object} agency   – { agency_name, logo_url, email, website }
 * @param {Date}   [generatedOn]
 */
export async function downloadClientReportPDF(report, agency = {}, generatedOn = new Date()) {
  const agencyLogoUrl = await resolvePdfImage(agency.logo_url)

  await downloadPdf(
    <ClientReportPDF
      report={report}
      agencyName={agency.agency_name}
      agencyLogoUrl={agencyLogoUrl}
      agencyEmail={agency.email}
      agencyWebsite={agency.website}
      generatedOn={generatedOn}
    />,
    pdfFileName('Report', report?.client?.name || 'Client', generatedOn),
  )
}
