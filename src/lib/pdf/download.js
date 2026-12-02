import { format } from 'date-fns'
import { pdf } from '@react-pdf/renderer'

const slug = (text) =>
  String(text ?? '')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')

/**
 * The one file name pattern for PDFs: `<Kind>-<Name>-<yyyy-MM-dd>.pdf`,
 * e.g. `Invoice-INV-2026-007-2026-12-02.pdf`. The name is reduced to letters,
 * digits and dashes; without one it is `<Kind>-<yyyy-MM-dd>.pdf`.
 */
export function pdfFileName(kind, name, date = new Date()) {
  return [kind, slug(name), format(date, 'yyyy-MM-dd')].filter(Boolean).join('-') + '.pdf'
}

/** Render a react-pdf document to a Blob. */
export function renderPdf(document) {
  return pdf(document).toBlob()
}

/** Hand a Blob to the browser as a download. */
export function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const a = window.document.createElement('a')
  a.href = url
  a.download = fileName
  window.document.body.appendChild(a)
  a.click()
  window.document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/** Render a react-pdf document and download it. Throws, so the caller can show the error. */
export async function downloadPdf(document, fileName) {
  saveBlob(await renderPdf(document), fileName)
}
