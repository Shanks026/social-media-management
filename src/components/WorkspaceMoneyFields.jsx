import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  CURRENCIES,
  LOCALES,
  currencyLabel,
  localeLabel,
  suggestedLocale,
} from '@/lib/domain/workspaceCurrency'

/**
 * The Workspace currency and Number format pickers (ADR 0013, #297), shared by
 * onboarding and Settings. Offers only the supported values from the domain
 * module. Picking a currency pre-fills its suggested locale; the locale can
 * then be changed on its own.
 *
 *   <WorkspaceMoneyFields value={{ currency, locale }} onChange={setMoney} />
 */
export default function WorkspaceMoneyFields({ value, onChange, disabled, idPrefix = 'workspace-money' }) {
  const { currency, locale } = value
  const currencyId = `${idPrefix}-currency`
  const localeId = `${idPrefix}-locale`

  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor={currencyId}>Currency</Label>
        <Select
          value={currency}
          onValueChange={(next) => onChange({ currency: next, locale: suggestedLocale(next) })}
          disabled={disabled}
        >
          <SelectTrigger id={currencyId} className="w-full">
            <SelectValue placeholder="Select a currency" />
          </SelectTrigger>
          <SelectContent>
            {CURRENCIES.map((code) => (
              <SelectItem key={code} value={code}>
                {currencyLabel(code)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <Label htmlFor={localeId}>Number format</Label>
        <Select
          value={locale}
          onValueChange={(next) => onChange({ currency, locale: next })}
          disabled={disabled}
        >
          <SelectTrigger id={localeId} className="w-full">
            <SelectValue placeholder="Select a number format" />
          </SelectTrigger>
          <SelectContent>
            {LOCALES.map((tag) => (
              <SelectItem key={tag} value={tag}>
                {localeLabel(tag)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
