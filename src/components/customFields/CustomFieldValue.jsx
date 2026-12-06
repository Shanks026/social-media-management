import { Check } from 'lucide-react'

import { useWorkspaceMoney } from '@/api/useWorkspaceMoney'
import { Badge } from '@/components/ui/badge'
import { formatDate } from '@/lib/format'
import { isEmptyValue } from '@/lib/domain/customFields'
import { cn } from '@/lib/utils'

/**
 * One Custom field value as text, by type: money in the Workspace currency,
 * dates as "31 Mar 2027", links without their scheme. An empty value shows
 * `empty` (nothing by default; table cells stay empty).
 */
export function CustomFieldValue({ field, value, empty = null, className }) {
  const { formatCurrency } = useWorkspaceMoney()

  if (field.type === 'checkbox') {
    if (!value) return empty
    return (
      <span className={cn('inline-flex items-center gap-1.5', className)}>
        <span className="flex size-4 items-center justify-center rounded border border-foreground bg-foreground text-background">
          <Check className="size-3" />
        </span>
        Yes
      </span>
    )
  }
  if (isEmptyValue(value)) return empty

  switch (field.type) {
    case 'money':
      return <span className={cn('tabular-nums', className)}>{formatCurrency(value)}</span>
    case 'number':
      return <span className={cn('tabular-nums', className)}>{Number(value).toLocaleString()}</span>
    case 'date':
      return <span className={className}>{formatDate(value)}</span>
    case 'url':
      return (
        <a
          href={value}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
          className={cn('truncate underline decoration-muted-foreground/50 underline-offset-2 hover:decoration-foreground', className)}
        >
          {String(value).replace(/^https?:\/\//, '')}
        </a>
      )
    case 'single_select':
      return <OptionBadge field={field} optionKey={value} className={className} />
    case 'multi_select':
      return (
        <span className={cn('flex min-w-0 flex-wrap gap-1', className)}>
          {[].concat(value).map((k) => <OptionBadge key={k} field={field} optionKey={k} />)}
        </span>
      )
    case 'long_text':
      return <span className={cn('whitespace-pre-wrap break-words', className)}>{value}</span>
    default:
      return <span className={cn('break-words', className)}>{String(value)}</span>
  }
}

/** A select option as its coloured badge; a Key the field doesn't know shows as is. */
export function OptionBadge({ field, optionKey, className }) {
  const option = field.options?.find((o) => o.key === optionKey)
  return (
    <Badge size="sm" tone={option?.color || 'slate'} dot className={className}>
      {option?.label ?? optionKey}
    </Badge>
  )
}
