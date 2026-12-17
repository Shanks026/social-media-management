// Workspace currency and Workspace locale vocabulary (ADR 0013, ADR 0006).
// CURRENCIES mirrors agency_profile_currency_check and LOCALES mirrors
// agency_profile_locale_check; statusDrift.test.js keeps them equal. Adding a
// value is a migration plus an entry here. Pure data, no JSX.
//
// The locale formats numbers and money only, never dates.

/** Supported Workspace currencies, ISO 4217. */
export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD']

/** Supported Workspace locales ("Number format"), BCP 47. */
export const LOCALES = ['en-IN', 'en-US', 'en-GB', 'de-DE', 'fr-FR', 'en-AE', 'en-SG', 'en-AU', 'en-CA']

/** What a workspace uses until the Owner chooses, and while the profile loads. */
export const DEFAULT_CURRENCY = 'INR'
export const DEFAULT_LOCALE = 'en-IN'

/** The locale pre-filled when the Owner picks a currency. */
export const SUGGESTED_LOCALE = {
  INR: 'en-IN',
  USD: 'en-US',
  EUR: 'de-DE',
  GBP: 'en-GB',
  AED: 'en-AE',
  SGD: 'en-SG',
  AUD: 'en-AU',
  CAD: 'en-CA',
}

const CURRENCY_NAMES = {
  INR: 'Indian rupee',
  USD: 'US dollar',
  EUR: 'Euro',
  GBP: 'British pound',
  AED: 'UAE dirham',
  SGD: 'Singapore dollar',
  AUD: 'Australian dollar',
  CAD: 'Canadian dollar',
}

// Name plus a sample number, so the Owner sees the grouping they pick.
const LOCALE_LABELS = {
  'en-IN': 'Indian (1,23,456.78)',
  'en-US': 'US (123,456.78)',
  'en-GB': 'UK (123,456.78)',
  'de-DE': 'German (1.234,56)',
  'fr-FR': 'French (1 234,56)',
  'en-AE': 'UAE (123,456.78)',
  'en-SG': 'Singapore (123,456.78)',
  'en-AU': 'Australian (123,456.78)',
  'en-CA': 'Canadian (123,456.78)',
}

/**
 * The { currency, locale } the money formatters take, read off any row that
 * carries them (the Agency profile, the public proposal). A missing row or
 * value falls back to the defaults above, one at a time.
 */
export function toMoney(row) {
  return {
    currency: row?.currency || DEFAULT_CURRENCY,
    locale: row?.locale || DEFAULT_LOCALE,
  }
}

export function suggestedLocale(currency) {
  return SUGGESTED_LOCALE[currency] ?? DEFAULT_LOCALE
}

/** "US dollar (USD)"; an unknown code comes back as itself. */
export function currencyLabel(currency) {
  const name = CURRENCY_NAMES[currency]
  return name ? `${name} (${currency})` : currency
}

/** "German (1.234,56)"; an unknown tag comes back as itself. */
export function localeLabel(locale) {
  return LOCALE_LABELS[locale] ?? locale
}
