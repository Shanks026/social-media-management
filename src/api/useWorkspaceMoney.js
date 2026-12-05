import { useMemo } from 'react'
import { useSubscription } from '@/api/useSubscription'
import {
  DEFAULT_MONEY,
  currencySymbol,
  formatAxisCurrency,
  formatCompactCurrency,
  formatCurrency,
} from '@/lib/format'

/**
 * The Workspace currency and locale (ADR 0013, #295), read from the Agency
 * profile through useSubscription(), with the money formatters bound to them.
 * INR / en-IN until the profile has loaded, or when it has no currency yet.
 *
 *   const { formatCurrency, formatCompactCurrency, symbol } = useWorkspaceMoney()
 *   formatCurrency(1234)                  // "$1,234"
 *   formatCurrency(1200, { decimals: 2 }) // "$1,200.00"
 *
 * `money` is the plain { currency, locale } to hand to code outside React
 * (PDF generators, the invoice sender).
 */
export function useWorkspaceMoney() {
  const { data: sub } = useSubscription()
  const currency = sub?.currency || DEFAULT_MONEY.currency
  const locale = sub?.locale || DEFAULT_MONEY.locale

  return useMemo(() => {
    const money = { currency, locale }
    return {
      currency,
      locale,
      money,
      symbol: currencySymbol(money),
      formatCurrency: (amount, options) => formatCurrency(amount, money, options),
      formatCompactCurrency: (amount) => formatCompactCurrency(amount, money),
      formatAxisCurrency: (value) => formatAxisCurrency(value, money),
    }
  }, [currency, locale])
}
