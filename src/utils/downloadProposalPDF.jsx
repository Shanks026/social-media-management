import ProposalPDF from '@/components/proposals/ProposalPDF'
import { downloadPdf, pdfFileName, terceroMark } from '@/lib/pdf'

/**
 * Generate and download a proposal PDF.
 *
 * @param {object} proposal – Proposal object with line_items, title, etc.
 * @param {object} agency   – Agency branding (agency_name, logo_url, branding_agency_sidebar, etc.)
 * @param {object} money    – { currency, locale }, from useWorkspaceMoney()
 */
export async function downloadProposalPDF(proposal, agency = {}, money) {
  // The Tercero logo stands in when agency branding is not shown.
  const terceroLogoDataUrl = agency.branding_agency_sidebar ? null : await terceroMark()

  await downloadPdf(
    <ProposalPDF proposal={proposal} agency={agency} money={money} terceroLogoDataUrl={terceroLogoDataUrl} />,
    pdfFileName('Proposal', proposal.client_name || proposal.prospect_name),
  )
}
