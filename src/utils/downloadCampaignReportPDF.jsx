import CampaignReportPDF from '@/components/campaigns/CampaignReportPDF'
import { downloadPdf, pdfFileName, resolvePdfImage, showPoweredBy } from '@/lib/pdf'

/**
 * Generate and download a campaign's report.
 *
 * @param {object} opts
 * @param {object} opts.campaign
 * @param {object} opts.analytics – useCampaignAnalytics() data
 * @param {object[]} opts.posts   – the campaign's Deliverables
 * @param {object} opts.agency    – { agency_name, logo_url, branding_powered_by }
 */
export async function downloadCampaignReportPDF({ campaign, analytics, posts, agency = {} }) {
  const agencyLogoUrl = await resolvePdfImage(agency.logo_url)

  await downloadPdf(
    <CampaignReportPDF
      campaign={campaign}
      analytics={analytics}
      posts={posts}
      agencyName={agency.agency_name ?? 'Tercero'}
      agencyLogoUrl={agencyLogoUrl}
      poweredBy={showPoweredBy(agency)}
    />,
    pdfFileName('Campaign', campaign.name),
  )
}
