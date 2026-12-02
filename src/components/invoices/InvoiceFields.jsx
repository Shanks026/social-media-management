import { format } from 'date-fns'
import { Calendar as CalendarIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { INVOICE_CATEGORIES, PAYMENT_TERMS } from '@/utils/constants'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

// Fields shared by the invoice dialog and the recurring invoice dialog. Each is
// controlled (`value` / `onChange`) so either form library can drive it.
//
// Inside a <form>, Radix Select's hidden native select reports '' when the value
// arrives before its options (a reset seeding the form). The selects ignore
// that, or a freshly seeded invoice would lose its client and category.

/** A field's label, with a red * when it is required. */
export function FieldLabel({ children, required }) {
  return (
    <Label className="text-xs font-medium text-muted-foreground">
      {children} {required && <span className="text-destructive">*</span>}
    </Label>
  )
}

/** The client picker, with each client's logo or initial. */
export function InvoiceClientSelect({ clients, value, onChange, disabled, className }) {
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v)} disabled={disabled}>
      <SelectTrigger aria-label="Client" className={cn('w-full', disabled && 'opacity-60', className)}>
        <SelectValue placeholder="Select a client" />
      </SelectTrigger>
      <SelectContent>
        {clients.map((client) => (
          <SelectItem key={client.id} value={client.id}>
            <div className="flex items-center gap-2">
              {client.logo_url ? (
                <img src={client.logo_url} alt="" className="size-4 rounded-sm object-cover" />
              ) : (
                <div className="size-4 rounded-sm bg-muted flex items-center justify-center text-[8px] font-bold text-muted-foreground">
                  {client.name?.[0]}
                </div>
              )}
              {client.name}
            </div>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function InvoiceCategorySelect({ value, onChange, disabled }) {
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v)} disabled={disabled}>
      <SelectTrigger aria-label="Category" className={cn('w-full', disabled && 'opacity-60')}>
        <SelectValue placeholder="Select category" />
      </SelectTrigger>
      <SelectContent>
        {INVOICE_CATEGORIES.map((cat) => (
          <SelectItem key={cat} value={cat}>
            {cat}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function PaymentTermsSelect({ value, onChange, disabled, placeholder = 'Select terms (opt)' }) {
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v)} disabled={disabled}>
      <SelectTrigger aria-label="Payment terms" className={cn('w-full', disabled && 'opacity-60')}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {PAYMENT_TERMS.map((term) => (
          <SelectItem key={term} value={term}>
            {term}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** A date button opening a calendar. `isDisabledDate(date)` greys out days. */
export function InvoiceDateField({ label, value, onChange, disabled, isDisabledDate }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          disabled={disabled}
          aria-label={label}
          className={cn(
            'w-full justify-start text-left font-normal text-sm',
            !value && 'text-muted-foreground',
            disabled && 'opacity-60',
          )}
        >
          <CalendarIcon className="mr-2 h-3.5 w-3.5" />
          {value ? format(value, 'MMM d, yyyy') : 'Select'}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar mode="single" selected={value} onSelect={onChange} disabled={isDisabledDate} initialFocus />
      </PopoverContent>
    </Popover>
  )
}
