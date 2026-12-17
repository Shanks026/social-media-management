import { useRef, useState } from 'react'
import { Lock, Plus } from 'lucide-react'
import { toast } from 'sonner'

import { useSetCustomFieldValue } from '@/api/customFields'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { CustomFieldDialog } from './CustomFieldDialog'
import { CustomFieldInput } from './CustomFieldInput'
import { CustomFieldValue, OptionBadge } from './CustomFieldValue'
import { customFieldValueError, isEmptyValue } from '@/lib/domain/customFields'
import { FieldTypeIcon } from './FieldTypeIcon'

const showError = (err) => toast.error(err.message || 'Something went wrong')
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * One label-and-value row of a record's attributes, Attio style. The value
 * column holds anything; Custom field rows pass an editable value.
 */
export function AttributeRow({ label, icon, hint, labelWidth = 124, children, labelTestId }) {
  const text = <span className="truncate" data-testid={labelTestId}>{label}</span>
  return (
    <div
      data-slot="attribute-row"
      className="grid min-h-8 items-start gap-x-2 py-0.5"
      style={{ gridTemplateColumns: `${labelWidth}px minmax(0, 1fr)` }}
    >
      <dt className="flex h-8 min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
        {icon}
        {hint ? (
          <Tooltip>
            <TooltipTrigger asChild>{text}</TooltipTrigger>
            <TooltipContent>{hint}</TooltipContent>
          </Tooltip>
        ) : text}
      </dt>
      <dd className="flex min-h-8 min-w-0 items-center text-[13px] text-foreground">{children}</dd>
    </div>
  )
}

/**
 * A Custom field value edited in place: click, change, Enter or click away
 * to save that one value; Escape cancels. Checkboxes save on click. Read-only
 * when `writable` is false.
 */
export function InlineCustomFieldValue({ field, value, recordType, recordId, writable, emptyHint = 'Set a value…', className }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  // A multi select's picks while its menu is open, so quick toggles build on
  // each other before the saved value comes back.
  const [picked, setPicked] = useState(null)
  const closed = useRef(false)
  const save = useSetCustomFieldValue({ onError: showError })

  const commit = (next) => {
    if (closed.current) return
    // A wrong value says what it needs and stays in the editor.
    const problem = customFieldValueError(field, next)
    if (problem) {
      toast.error(problem)
      return
    }
    closed.current = true
    setEditing(false)
    if (!same(next, value) && !(isEmptyValue(next) && isEmptyValue(value))) {
      save.mutate({ recordType, recordId, key: field.key, value: next })
    }
  }

  if (field.type === 'checkbox') {
    return writable ? (
      <Checkbox
        aria-label={field.label}
        checked={!!value}
        onClick={(e) => e.stopPropagation()}
        onCheckedChange={(checked) => save.mutate({ recordType, recordId, key: field.key, value: checked === true })}
      />
    ) : (
      <CustomFieldValue field={field} value={value} />
    )
  }

  if (!writable) {
    return <CustomFieldValue field={field} value={value} className={className} />
  }

  // Pickers offer the active options, plus an archived one the record holds.
  const offered = (held) => (field.options ?? []).filter((o) => !o.is_archived || held.includes(o.key))

  if (field.type === 'single_select') {
    return (
      <Select
        // No value shows the placeholder; "None" in the list clears one.
        value={value ?? ''}
        onValueChange={(next) => save.mutate({ recordType, recordId, key: field.key, value: next === '__none' ? null : next })}
      >
        <SelectTrigger
          aria-label={field.label}
          onClick={(e) => e.stopPropagation()}
          className="-mx-1.5 h-7 w-auto max-w-full gap-1 border-0 bg-transparent px-1.5 text-[13px] shadow-none hover:bg-muted/70 [&>svg:last-child]:opacity-0 hover:[&>svg:last-child]:opacity-60"
        >
          <SelectValue placeholder={<span className="text-muted-foreground/70">{emptyHint}</span>} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__none"><span className="text-muted-foreground">None</span></SelectItem>
          {offered(value ? [value] : []).map((o) => (
            <SelectItem key={o.key} value={o.key}><OptionBadge field={field} optionKey={o.key} /></SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }

  if (field.type === 'multi_select') {
    const held = picked ?? (Array.isArray(value) ? value : [])
    const toggle = (key, on) => {
      const next = on ? [...held, key] : held.filter((k) => k !== key)
      setPicked(next)
      save.mutate({ recordType, recordId, key: field.key, value: next })
    }
    return (
      <DropdownMenu onOpenChange={(open) => !open && setPicked(null)}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Edit ${field.label}`}
            onClick={(e) => e.stopPropagation()}
            className={cn('-mx-1.5 flex min-h-7 w-[calc(100%+0.75rem)] min-w-0 items-center rounded-md px-1.5 py-0.5 text-left transition-colors hover:bg-muted/70', className)}
          >
            <CustomFieldValue field={field} value={held} empty={<span className="text-muted-foreground/70">{emptyHint}</span>} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" onClick={(e) => e.stopPropagation()}>
          {offered(held).map((o) => (
            <DropdownMenuCheckboxItem
              key={o.key}
              checked={held.includes(o.key)}
              onCheckedChange={(on) => toggle(o.key, on)}
              onSelect={(e) => e.preventDefault()}
            >
              {o.label}
            </DropdownMenuCheckboxItem>
          ))}
          {offered(held).length === 0 && <p className="px-2 py-1.5 text-[13px] text-muted-foreground">No options yet.</p>}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  if (editing) {
    return (
      <CustomFieldInput
        autoFocus
        aria-label={field.label}
        field={field}
        value={draft}
        onChange={setDraft}
        onCommit={commit}
        onCancel={() => {
          closed.current = true
          setEditing(false)
        }}
        onClick={(e) => e.stopPropagation()}
        className="py-0.5"
      />
    )
  }

  return (
    <button
      type="button"
      aria-label={`Edit ${field.label}`}
      onClick={(e) => {
        e.stopPropagation()
        closed.current = false
        setDraft(value)
        setEditing(true)
      }}
      className={cn('-mx-1.5 flex min-h-7 w-[calc(100%+0.75rem)] min-w-0 items-center rounded-md px-1.5 text-left transition-colors hover:bg-muted/70', className)}
    >
      <CustomFieldValue field={field} value={value} empty={<span className="text-muted-foreground/70">{emptyHint}</span>} />
    </button>
  )
}

/**
 * A record's active Custom fields as attribute rows, edited in place where
 * the caller may write the record, with "+ Add field" for those who may
 * define fields (`defineLocked` shows it locked when the Plan lacks Custom
 * fields). `values` is the record's custom_fields object.
 */
export function CustomFieldsList({ recordType, recordId, fields, values = {}, writable, canDefine, defineLocked, labelWidth }) {
  const [adding, setAdding] = useState(false)
  return (
    <>
      <dl>
        {fields.map((f) => (
          <AttributeRow
            key={f.id}
            label={f.label}
            labelTestId="custom-field-label"
            hint={f.description}
            icon={<FieldTypeIcon type={f.type} />}
            labelWidth={labelWidth}
          >
            <InlineCustomFieldValue
              field={f}
              value={values?.[f.key]}
              recordType={recordType}
              recordId={recordId}
              writable={writable}
            />
          </AttributeRow>
        ))}
      </dl>
      {canDefine && (
        <>
          <Button variant="ghost" size="sm" className="-mx-2 mt-1 h-7 px-2 text-muted-foreground" onClick={() => setAdding(true)}>
            <Plus className="size-3.5" /> Add field
          </Button>
          <CustomFieldDialog open={adding} onOpenChange={setAdding} recordType={recordType} />
        </>
      )}
      {!canDefine && defineLocked && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-block">
              <Button variant="ghost" size="sm" disabled className="-mx-2 mt-1 h-7 cursor-not-allowed px-2 text-muted-foreground opacity-50">
                <Plus className="size-3.5" /> Add field <Lock size={12} />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent>Available on Velocity & Quantum</TooltipContent>
        </Tooltip>
      )}
    </>
  )
}
