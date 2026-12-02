import CalendarReportPDF from '@/pages/calendar/CalendarReportPDF'
import { downloadPdf, pdfFileName, resolvePdfImage, showPoweredBy } from '@/lib/pdf'

/**
 * Generate and download the calendar report for a period.
 *
 * @param {object} opts
 * @param {object} opts.reportData   – buildCalendarReport() output
 * @param {string} opts.period       – the period as shown in the report
 * @param {string} opts.periodName   – the period for the file name (getPeriodFilename)
 * @param {object} opts.agency       – { agency_name, logo_url, branding_powered_by }
 */
export async function downloadCalendarReportPDF({ reportData, period, periodName, agency = {} }) {
  const agencyLogoUrl = await resolvePdfImage(agency.logo_url)

  await downloadPdf(
    <CalendarReportPDF
      reportData={reportData}
      agencyName={agency.agency_name}
      agencyLogoUrl={agencyLogoUrl}
      period={period}
      poweredBy={showPoweredBy(agency)}
    />,
    pdfFileName('Calendar', periodName),
  )
}
