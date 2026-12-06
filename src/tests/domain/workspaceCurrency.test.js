// #294 (ADR 0013): the supported Workspace currencies and locales, and the
// locale each currency suggests when the Owner picks it.
import { describe, it, expect } from 'vitest'
import {
  CURRENCIES,
  LOCALES,
  DEFAULT_CURRENCY,
  DEFAULT_LOCALE,
  suggestedLocale,
  currencyLabel,
  localeLabel,
  toMoney,
} from '@/lib/domain/workspaceCurrency'

describe('workspace currency vocabulary', () => {
  it('defaults to INR with Indian number format', () => {
    expect(DEFAULT_CURRENCY).toBe('INR')
    expect(DEFAULT_LOCALE).toBe('en-IN')
  })

  it.each([
    ['INR', 'en-IN'],
    ['USD', 'en-US'],
    ['EUR', 'de-DE'],
    ['GBP', 'en-GB'],
    ['AED', 'en-AE'],
    ['SGD', 'en-SG'],
    ['AUD', 'en-AU'],
    ['CAD', 'en-CA'],
  ])('%s suggests %s', (currency, locale) => {
    expect(suggestedLocale(currency)).toBe(locale)
  })

  it('suggests only supported locales, for every currency', () => {
    for (const c of CURRENCIES) expect(LOCALES).toContain(suggestedLocale(c))
  })

  it('falls back to the default locale for an unknown currency', () => {
    expect(suggestedLocale('JPY')).toBe('en-IN')
    expect(suggestedLocale(undefined)).toBe('en-IN')
  })

  it('labels currencies and locales for pickers', () => {
    expect(currencyLabel('USD')).toBe('US dollar (USD)')
    expect(currencyLabel('INR')).toBe('Indian rupee (INR)')
    expect(localeLabel('de-DE')).toBe('German (1.234,56)')
    expect(localeLabel('en-IN')).toBe('Indian (1,23,456.78)')
    for (const c of CURRENCIES) expect(currencyLabel(c)).toMatch(/\S/)
    for (const l of LOCALES) expect(localeLabel(l)).toMatch(/\S/)
  })
})

describe('toMoney', () => {
  it('reads the currency and locale off a row', () => {
    expect(toMoney({ currency: 'USD', locale: 'en-GB', other: 1 })).toEqual({ currency: 'USD', locale: 'en-GB' })
  })

  it('falls back to INR / en-IN for a missing row or value', () => {
    expect(toMoney(null)).toEqual({ currency: 'INR', locale: 'en-IN' })
    expect(toMoney({ currency: 'EUR', locale: null })).toEqual({ currency: 'EUR', locale: 'en-IN' })
    expect(toMoney({ currency: '', locale: 'de-DE' })).toEqual({ currency: 'INR', locale: 'de-DE' })
  })
})
