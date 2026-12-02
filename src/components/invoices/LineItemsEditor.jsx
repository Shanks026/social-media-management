import { useFieldArray } from 'react-hook-form'
import { Plus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { FieldLabel } from '@/components/invoices/InvoiceFields'
import { EMPTY_ITEM } from '@/components/invoices/lineItems'

const headerClass = 'text-[10px] font-medium text-muted-foreground uppercase tracking-wider'
const ROW = 'grid grid-cols-[1fr_60px_90px_28px] gap-2'

/**
 * The invoice's line items, a react-hook-form field array at `name` (default
 * "items"). There is always at least one row. `disabled` locks every row and
 * hides Add Item and the remove buttons. Locked rows are readOnly, not
 * disabled, so react-hook-form keeps their values.
 */
export function LineItemsEditor({ control, register, name = 'items', disabled }) {
  const { fields, append, remove } = useFieldArray({ control, name })

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <FieldLabel required>Line Items</FieldLabel>
        {!disabled && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => append({ ...EMPTY_ITEM })}
            className="h-7 text-xs gap-1 text-primary"
          >
            <Plus className="size-3" />
            Add Item
          </Button>
        )}
      </div>

      <div className={cn(ROW, 'px-1')}>
        <span className={headerClass}>Description</span>
        <span className={headerClass}>Qty</span>
        <span className={headerClass}>Unit Price</span>
        <span />
      </div>

      {fields.map((field, index) => (
        <div key={field.id} className={cn(ROW, 'items-center')}>
          <Input
            placeholder="Description"
            aria-label={`Item ${index + 1} description`}
            readOnly={disabled}
            className={cn('h-8 text-xs', disabled && 'opacity-60')}
            {...register(`${name}.${index}.description`)}
          />
          <Input
            type="number"
            min="1"
            step="1"
            aria-label={`Item ${index + 1} quantity`}
            readOnly={disabled}
            className={cn('h-8 text-xs text-center', disabled && 'opacity-60')}
            {...register(`${name}.${index}.quantity`)}
          />
          <Input
            type="number"
            min="0"
            step="0.01"
            placeholder="0"
            aria-label={`Item ${index + 1} unit price`}
            readOnly={disabled}
            className={cn('h-8 text-xs', disabled && 'opacity-60')}
            {...register(`${name}.${index}.unit_price`)}
          />
          {disabled ? (
            <span />
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => remove(index)}
              disabled={fields.length <= 1}
              aria-label={`Remove item ${index + 1}`}
              className="h-7 w-7 text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-3" />
            </Button>
          )}
        </div>
      ))}
    </div>
  )
}
