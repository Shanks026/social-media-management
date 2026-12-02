import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { register, toBlob } = vi.hoisted(() => ({
  register: vi.fn(),
  toBlob: vi.fn(),
}))

vi.mock('@react-pdf/renderer', () => ({
  Font: { register },
  pdf: () => ({ toBlob }),
}))

import { registerPdfFonts } from '@/lib/pdf/fonts'
import { pdfFileName, downloadPdf } from '@/lib/pdf/download'
import { isSvgUrl, resolvePdfImage } from '@/lib/pdf/images'

describe('pdfFileName', () => {
  const day = new Date(2026, 11, 2)

  it('is <Kind>-<Name>-<yyyy-MM-dd>.pdf', () => {
    expect(pdfFileName('Invoice', 'INV-2026-007', day)).toBe('Invoice-INV-2026-007-2026-12-02.pdf')
  })

  it('reduces the name to letters, digits and dashes', () => {
    expect(pdfFileName('Campaign', '  Spring launch / Q2! ', day)).toBe('Campaign-Spring-launch-Q2-2026-12-02.pdf')
  })

  it('leaves the name out when there is none', () => {
    expect(pdfFileName('Proposal', undefined, day)).toBe('Proposal-2026-12-02.pdf')
    expect(pdfFileName('Proposal', '***', day)).toBe('Proposal-2026-12-02.pdf')
  })
})

describe('registerPdfFonts', () => {
  it('registers Inter once, from the full glyph set', () => {
    registerPdfFonts()
    registerPdfFonts()

    expect(register).toHaveBeenCalledTimes(1)
    const { family, fonts } = register.mock.calls[0][0]
    expect(family).toBe('Inter')
    expect(fonts.map((f) => f.fontWeight)).toEqual([400, 500, 600, 700])
    for (const f of fonts) expect(f.src).toContain('inter-ui')
  })

  it('is the only Font.register in the app', () => {
    // Every source file's text, through Vite (no file system access in jsdom).
    const sources = import.meta.glob(['/src/**/*.{js,jsx}', '!/src/tests/**'], {
      query: '?raw',
      import: 'default',
      eager: true,
    })
    const offenders = Object.entries(sources)
      .filter(([, text]) => text.includes('Font.register('))
      .map(([path]) => path)
    expect(Object.keys(sources).length).toBeGreaterThan(100)
    expect(offenders).toEqual(['/src/lib/pdf/fonts.js'])
  })
})

describe('resolvePdfImage', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('passes raster images through and turns nothing into null', async () => {
    expect(await resolvePdfImage('https://cdn.test/logo.png')).toBe('https://cdn.test/logo.png')
    expect(await resolvePdfImage(null)).toBeNull()
    expect(await resolvePdfImage('')).toBeNull()
  })

  it('recognises SVGs, query strings included', () => {
    expect(isSvgUrl('https://cdn.test/logo.SVG?token=1')).toBe(true)
    expect(isSvgUrl('https://cdn.test/logo.png')).toBe(false)
  })

  it('returns null, without throwing, when an SVG cannot be drawn', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(await resolvePdfImage('https://cdn.test/logo.svg')).toBeNull()
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
})

describe('downloadPdf', () => {
  beforeEach(() => {
    toBlob.mockReset()
    URL.createObjectURL = vi.fn(() => 'blob:pdf')
    URL.revokeObjectURL = vi.fn()
  })

  it('renders, downloads under the given name and frees the URL', async () => {
    toBlob.mockResolvedValue(new Blob(['%PDF']))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      expect(this.download).toBe('Invoice-INV-1-2026-12-02.pdf')
      expect(this.href).toBe('blob:pdf')
    })

    await downloadPdf({}, 'Invoice-INV-1-2026-12-02.pdf')

    expect(click).toHaveBeenCalledTimes(1)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:pdf')
    click.mockRestore()
  })

  it('throws when rendering fails, so the caller can show the error', async () => {
    toBlob.mockRejectedValue(new Error('render failed'))
    await expect(downloadPdf({}, 'x.pdf')).rejects.toThrow('render failed')
  })
})
