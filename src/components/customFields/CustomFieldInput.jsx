import { useWorkspaceMoney } from '@/api/useWorkspaceMoney'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

const parseNumber = (raw) => (raw === '' ? null : Number(raw))

/**
 * The editor of one Custom field value, by type. Controlled: `value` and
 * `onChange(next)`. `onCommit(next)` fires on Enter (Ctrl/⌘+Enter for long
 * text) and on blur; `onCancel` on Escape. Checkboxes are edited where they
 * show, not here.
 */
export function CustomFieldInput({ field, value, onChange, onCommit, onCancel, autoFocus, className, ...rest }) {
  const { symbol } = useWorkspaceMoney()

  const keyDown = (e, next) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onCancel?.()
    } else if (e.key === 'Enter' && (field.type !== 'long_text' || e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      onCommit?.(next)
    }
  }

  if (field.type === 'long_text') {
    return (
      <Textarea
        autoFocus={autoFocus}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => onCommit?.(e.target.value)}
        onKeyDown={(e) => keyDown(e, e.currentTarget.value)}
        className={cn('min-h-20 text-[13px]', className)}
        {...rest}
      />
    )
  }

  const numeric = field.type === 'number' || field.type === 'money'
  const type = numeric ? 'number' : field.type === 'date' ? 'date' : field.type === 'url' ? 'url' : 'text'
  const read = (target) => (numeric ? parseNumber(target.value) : target.value)

  return (
    <div className={cn('relative w-full', className)}>
      {field.type === 'money' && (
        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[13px] text-muted-foreground">
          {symbol}
        </span>
      )}
      <Input
        autoFocus={autoFocus}
        type={type}
        step={numeric ? 'any' : undefined}
        inputMode={numeric ? 'decimal' : undefined}
        placeholder={field.type === 'url' ? 'https://' : undefined}
        value={value ?? ''}
        onChange={(e) => onChange(read(e.target))}
        onBlur={(e) => onCommit?.(read(e.target))}
        onKeyDown={(e) => keyDown(e, read(e.currentTarget))}
        className={cn('h-8 text-[13px]', field.type === 'money' && 'pl-7')}
        {...rest}
      />
    </div>
  )
}
