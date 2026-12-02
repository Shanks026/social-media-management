import { Font } from '@react-pdf/renderer'

// Inter from inter-ui: the full glyph set. The Google Fonts "latin" subset has
// no Indian Rupee sign (U+20B9), so currency rendered blank. react-pdf keeps
// one registry per family, so registering "Inter" from two sources meant the
// module loaded last decided for every PDF: register it here, once.
const INTER = 'https://cdn.jsdelivr.net/npm/inter-ui@3.19.3/Inter%20(web)'

export const PDF_FONT_FAMILY = 'Inter'

let registered = false

/** Register the PDF font. Every PDF document calls this; only the first call does anything. */
export function registerPdfFonts() {
  if (registered) return
  Font.register({
    family: PDF_FONT_FAMILY,
    fonts: [
      { src: `${INTER}/Inter-Regular.woff`, fontWeight: 400 },
      { src: `${INTER}/Inter-Medium.woff`, fontWeight: 500 },
      { src: `${INTER}/Inter-SemiBold.woff`, fontWeight: 600 },
      { src: `${INTER}/Inter-Bold.woff`, fontWeight: 700 },
    ],
  })
  registered = true
}
