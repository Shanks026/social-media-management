// PROTOTYPE (throwaway, branch prototype/custom-fields): pieces shared by the
// record views and the list tables of Clients, Prospects and Deliverables.
import { useState } from 'react'
import { Lock, Plus } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { FieldDisplay, FieldInput, FieldTypeIcon } from './FieldValue'
import {
  FIELD_TYPES, activeFields, addField, canDefine, canWrite, ensureValues, setColumnVisible, setValue, useProtoStore,
} from './store'

const RECORD_NOUN = { client: 'Client', prospect: 'Prospect', deliverable: 'Deliverable' }

/** Inline-edit cell: click to edit, commit on blur / Enter / pick. */
export function InlineValue({ field, value, recordId, writable, className, emptyLabel }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  if (field.type === 'checkbox') {
    return writable
      ? <FieldInput field={field} value={value} onChange={() => {}} onCommit={(v) => setValue(recordId, field.key, v)} />
      : <FieldDisplay field={field} value={value} />
  }
  if (!editing) {
    return (
      <button
        type="button"
        disabled={!writable}
        onClick={() => { setDraft(value); setEditing(true) }}
        className={cn('w-full text-left rounded-md px-1.5 -mx-1.5 py-1 min-h-7 flex items-center', writable && 'hover:bg-muted/70 cursor-text', className)}
      >
        <FieldDisplay field={field} value={value} emptyLabel={emptyLabel ?? (writable ? 'Set a value…' : 'Empty')} />
      </button>
    )
  }
  const done = (v) => { setValue(recordId, field.key, v); setEditing(false) }
  if (field.type === 'multi_select') {
    return (
      <div className="space-y-1.5 py-1">
        <FieldInput field={field} value={draft} onChange={setDraft} />
        <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => done(draft)}>Done</Button>
      </div>
    )
  }
  return <FieldInput field={field} value={draft} onChange={setDraft} onCommit={done} autoFocus className={className} />
}

/** "+ Add field" from the record: define a field without leaving the page. */
export function QuickAddField({ recordType, trigger, onCreated, align = 'start' }) {
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState('')
  const [type, setType] = useState('text')
  const [options, setOptions] = useState('')
  const isSelect = type === 'single_select' || type === 'multi_select'
  const submit = () => {
    if (!label.trim()) return
    const created = addField({
      record_type: recordType, label, type,
      options: isSelect ? options.split(',').map((s) => s.trim()).filter(Boolean).map((l) => ({ label: l })) : [],
    })
    setLabel(''); setOptions(''); setType('text'); setOpen(false)
    onCreated?.(created)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align={align} className="w-72 space-y-3">
        <p className="text-sm font-medium">New {RECORD_NOUN[recordType]} field</p>
        <Input autoFocus placeholder="Field name" value={label} onChange={(e) => setLabel(e.target.value)} className="h-8" />
        <Select value={type} onValueChange={setType}>
          <SelectTrigger className="h-8 w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            {FIELD_TYPES.map((t) => (
              <SelectItem key={t.value} value={t.value}>
                <FieldTypeIcon type={t.value} /> {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {isSelect && (
          <Input placeholder="Options, comma separated" value={options} onChange={(e) => setOptions(e.target.value)} className="h-8" />
        )}
        <p className="text-xs text-muted-foreground">Every {RECORD_NOUN[recordType]} gets this field. Manage all fields in Settings → Fields.</p>
        <div className="flex justify-end"><Button size="sm" onClick={submit}>Create field</Button></div>
      </PopoverContent>
    </Popover>
  )
}


/**
 * Custom fields of one record as Attio attribute rows (label, then value),
 * edited in place. Used in the Prospect overview and the Deliverable sidebar.
 */
export function CustomFieldsList({ recordType, recordId, title = 'Custom fields', labelWidth = 124, className }) {
  const s = useProtoStore()
  const values = ensureValues(s, recordType, recordId)
  const writable = canWrite(s)
  const fields = activeFields(s, recordType)
  return (
    <section className={className}>
      <div className="mb-2 flex h-7 items-center justify-between">
        <h2 className="text-[13px] font-medium text-foreground">{title}</h2>
        {!writable && <Badge size="sm" variant="outline"><Lock /> View only</Badge>}
      </div>
      <dl>
        {fields.map((f) => (
          <div key={f.id} className="grid items-start gap-x-2 py-0.5" style={{ gridTemplateColumns: `${labelWidth}px 1fr` }}>
            <dt className="flex h-8 items-center gap-2 text-[13px] text-muted-foreground min-w-0">
              <FieldTypeIcon type={f.type} className="shrink-0" />
              <Tooltip>
                <TooltipTrigger asChild><span className="truncate">{f.label}</span></TooltipTrigger>
                {f.description && <TooltipContent>{f.description}</TooltipContent>}
              </Tooltip>
            </dt>
            <dd className="min-w-0 text-[13px]">
              <InlineValue field={f} value={values[f.key]} recordId={recordId} writable={writable} />
            </dd>
          </div>
        ))}
      </dl>
      {canDefine(s) && (
        <QuickAddField
          recordType={recordType}
          trigger={<Button variant="ghost" size="sm" className="mt-1 h-7 px-1.5 -mx-1.5 text-muted-foreground"><Plus className="size-3.5" /> Add field</Button>}
        />
      )}
    </section>
  )
}

/** The "+" header cell: show or hide Custom field columns, or make a new field. */
function AddColumnMenu({ recordType }) {
  const s = useProtoStore()
  const fields = activeFields(s, recordType)
  const visible = s.columns[recordType]
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground">
          <Plus className="size-3.5" /> Add column
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-2">
        <p className="px-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Custom fields</p>
        {fields.map((f) => (
          <label key={f.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted cursor-pointer">
            <Checkbox checked={visible.includes(f.key)} onCheckedChange={(v) => setColumnVisible(recordType, f.key, !!v)} />
            <FieldTypeIcon type={f.type} /> <span className="truncate">{f.label}</span>
          </label>
        ))}
        {fields.length === 0 && <p className="px-2 py-1.5 text-sm text-muted-foreground">No fields yet.</p>}
        <div className="mt-1 border-t border-border pt-1">
          {canDefine(s) ? (
            <QuickAddField
              recordType={recordType}
              align="end"
              onCreated={(f) => setColumnVisible(recordType, f.key, true)}
              trigger={<Button variant="ghost" size="sm" className="w-full justify-start"><Plus className="size-3.5" /> New field</Button>}
            />
          ) : (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">Owner and Admin add fields.</p>
          )}
        </div>
        <p className="px-2 pt-1 text-[11px] text-muted-foreground">Your columns are remembered for you only.</p>
      </PopoverContent>
    </Popover>
  )
}

/**
 * Columns to append to a CustomTable: one per visible Custom field, then the
 * "+ Add column" cell. Variant A shows values read-only (edit on the record);
 * variant B edits them in the cell.
 */
export function useCustomFieldColumns(recordType, variant, idOf = (row) => row.id) {
  const s = useProtoStore()
  const writable = canWrite(s) && variant === 'B'
  const fields = activeFields(s, recordType).filter((f) => s.columns[recordType].includes(f.key))
  return [
    ...fields.map((f) => ({
      header: f.label,
      icon: (props) => <FieldTypeIcon type={f.type} {...props} />,
      width: f.type === 'long_text' ? '240px' : f.type === 'multi_select' ? '200px' : '160px',
      align: f.type === 'money' || f.type === 'number' ? 'right' : undefined,
      render: (row) => {
        const values = ensureValues(s, recordType, idOf(row))
        if (!writable) {
          const v = values[f.key]
          if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null
          return <FieldDisplay field={f} value={v} className="truncate block" />
        }
        return (
          <div onClick={(e) => e.stopPropagation()} className="min-w-0">
            <InlineValue field={f} value={values[f.key]} recordId={idOf(row)} writable emptyLabel="" />
          </div>
        )
      },
    })),
    { header: <AddColumnMenu recordType={recordType} />, width: '130px', render: () => null },
  ]
}

export const TABLE_VARIANTS = [
  { key: 'A', name: 'Columns read-only, edit on the record' },
  { key: 'B', name: 'Columns editable in the cell' },
]
