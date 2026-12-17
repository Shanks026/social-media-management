import { useVocabularies } from '@/api/vocabularies'
import { cn } from '@/lib/utils'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

/**
 * The one picker for a Vocabulary value (ADR 0014, spec #301). Offers the
 * active values of `vocabulary` (only those of `anchor` when given) in the
 * workspace's order and reports the picked Key. A record's current value that
 * is archived (or a Key the Vocabulary doesn't know) stays showing at the top,
 * so editing an old record never silently changes it.
 *
 *   <VocabularyPicker vocabulary="finance_category" anchor="expense"
 *     value={field.value} onValueChange={field.onChange} />
 *
 * `exclude` lists Keys never offered (the Internal industry and tier on a
 * real Client); a record already holding one still shows it.
 * `noneLabel` adds a first choice for "no value" (an optional field); picking
 * it reports ''.
 *
 * Other props (id, aria-label, aria-invalid, name) go to the trigger, so it
 * works inside <FormControl>.
 */
const NONE = '__none__'

export default function VocabularyPicker({
  vocabulary,
  anchor,
  exclude,
  value,
  onValueChange,
  placeholder = 'Select…',
  noneLabel,
  disabled,
  className,
  size,
  ...triggerProps
}) {
  const { data: vocabularies, isLoading } = useVocabularies()
  const options = (vocabularies?.active(vocabulary, anchor) ?? []).filter(
    (o) => !exclude?.includes(o.key),
  )

  const current = value ? vocabularies?.find(vocabulary, value) : null
  const keepCurrent = !!value && !!vocabularies && !options.some((o) => o.key === value)
  const currentLabel = current?.label ?? value

  return (
    <Select
      value={value || (noneLabel ? NONE : '')}
      onValueChange={(next) => onValueChange?.(next === NONE ? '' : next)}
      disabled={disabled || isLoading}
    >
      <SelectTrigger className={cn('w-full', className)} size={size} {...triggerProps}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {noneLabel && <SelectItem value={NONE}>{noneLabel}</SelectItem>}
        {keepCurrent && (
          <SelectItem value={value}>
            {current?.is_archived ? `${currentLabel} (archived)` : currentLabel}
          </SelectItem>
        )}
        {options.map((option) => (
          <SelectItem key={option.key} value={option.key}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
