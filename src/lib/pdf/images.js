// react-pdf's <Image> cannot draw SVG, so SVG assets (agency logos,
// signatures, the Tercero mark) are drawn onto a canvas and handed over as
// PNG data URLs. The SVG is fetched as text and drawn from a local Blob URL,
// so the canvas is never tainted by a cross-origin Supabase URL.

const TERCERO_SVG_URL = '/TerceroLand.svg'
const SCALE = 3 // crisp output

export function isSvgUrl(url) {
  return typeof url === 'string' && url.split('?')[0].toLowerCase().endsWith('.svg')
}

// Width and height of the SVG: the image's own, then its viewBox, then 400x160.
function intrinsicSize(img, svgText) {
  let w = img.naturalWidth
  let h = img.naturalHeight
  if (!w || !h) {
    const vb = svgText.match(/viewBox\s*=\s*["']([\d.\-\s,]+)["']/i)
    if (vb) {
      const p = vb[1].trim().split(/[\s,]+/).map(Number)
      w = p[2]
      h = p[3]
    }
  }
  return w && h ? { w, h } : { w: 400, h: 160 }
}

/**
 * Draw an SVG to a PNG data URL. `size` is `{ height }` (width keeps the
 * aspect ratio) or `{ width, height }` (exact).
 */
export async function rasterizeSvg(svgUrl, size) {
  const svgText = await (await fetch(svgUrl)).text()
  return new Promise((resolve, reject) => {
    const img = new window.Image()
    img.onload = () => {
      const { w, h } = intrinsicSize(img, svgText)
      const height = size.height
      const width = size.width ?? height * (w / h)
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(width * SCALE)
      canvas.height = Math.round(height * SCALE)
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(img.src)
      resolve(canvas.toDataURL('image/png'))
    }
    img.onerror = reject
    img.src = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }))
  })
}

/**
 * An image a PDF can draw: an SVG becomes a PNG data URL `height` points tall,
 * anything else passes through. A failed conversion logs and returns null, so
 * the PDF still renders, without that image.
 */
export async function resolvePdfImage(url, height = 96) {
  if (!url || !isSvgUrl(url)) return url || null
  try {
    return await rasterizeSvg(url, { height })
  } catch (err) {
    console.error('Failed to rasterize SVG for a PDF:', err)
    return null
  }
}

/** The Tercero wordmark as a PNG data URL, for the Powered-by line. */
export function terceroMark() {
  return rasterizeSvg(TERCERO_SVG_URL, { width: 162, height: 27 })
}
