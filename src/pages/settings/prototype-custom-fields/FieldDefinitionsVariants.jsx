// PROTOTYPE (throwaway, branch prototype/custom-fields): how an Owner/Admin
// defines Custom fields in Settings → Fields. Two structurally different
// variants on /settings?tab=fields, switched by ?variant=A|B.
//   A  Record-type tabs, a table of fields, a dialog to create and edit
//   B  Split pane: every field grouped by record type on the left, the selected field's editor on the right
import { useState } from 'react'
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Lock, Plus, Trash2 } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select'
import { VOCABULARY_COLORS } from '@/lib/domain/vocabularies'
import { toneClasses } from '@/lib/statusTone'
import { cn } from '@/lib/utils'
import { FieldTypeIcon } from '@/pages/clients/prototype-custom-fields/FieldValue'
import {
  FIELD_TYPES, RECORD_TYPES, addField, addOption, canDefine, deleteField, moveField, updateField,
  updateOption, usageOf, useProtoStore,
} from '@/pages/clients/prototype-custom-fields/store'

export const FIELD_SETTINGS_VARIANTS = [
  { key: 'A', name: 'Tabs + table + dialog' },
  { key: 'B', name: 'Split pane editor' },
]

const typeLabel = (t) => FIELD_TYPES.find((x) => x.value === t)?.label
const isSelect = (t) => t === 'single_select' || t === 'multi_select'

function ColorDot({ color, onChange }) {
  return (
    <Select value={color} onValueChange={onChange}>
      <SelectTrigger className="h-7 w-14 px-2"><span className={cn('size-3 rounded-full', toneClasses(color).dot)} /></SelectTrigger>
      <SelectContent>
        {VOCABULARY_COLORS.map((c) => (
          <SelectItem key={c} value={c}><span className={cn('size-3 rounded-full inline-block', toneClasses(c).dot)} /> {c}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Options of a select field: Vocabulary values (Label, colour, archive). */
function OptionsEditor({ field }) {
  const [label, setLabel] = useState('')
  return (
    <div className="space-y-1.5">
      {field.options.map((o) => (
        <div key={o.key} className={cn('flex items-center gap-2', o.is_archived && 'opacity-50')}>
          <ColorDot color={o.color} onChange={(c) => updateOption(field.id, o.key, { color: c })} />
          <Input value={o.label} onChange={(e) => updateOption(field.id, o.key, { label: e.target.value })} className="h-7 text-sm" />
          <Button variant="ghost" size="icon-sm" onClick={() => updateOption(field.id, o.key, { is_archived: !o.is_archived })}>
            {o.is_archived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />}
          </Button>
        </div>
      ))}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (label.trim()) { addOption(field.id, label.trim()); setLabel('') } }}>
        <Input placeholder="Add an option" value={label} onChange={(e) => setLabel(e.target.value)} className="h-7 text-sm" />
        <Button type="submit" variant="outline" size="sm" className="h-7">Add</Button>
      </form>
    </div>
  )
}

function NewFieldDialog({ open, onOpenChange, recordType, onCreated }) {
  const [label, setLabel] = useState('')
  const [type, setType] = useState('text')
  const [description, setDescription] = useState('')
  const create = () => {
    if (!label.trim()) return
    const f = addField({ record_type: recordType, label, type, description })
    setLabel(''); setType('text'); setDescription('')
    onOpenChange(false)
    onCreated?.(f)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New {RECORD_TYPES.find((r) => r.value === recordType)?.label.slice(0, -1)} field</DialogTitle>
          <DialogDescription>The type can't change once the field exists.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Input autoFocus placeholder="Field name" value={label} onChange={(e) => setLabel(e.target.value)} />
          <div className="grid grid-cols-3 gap-2">
            {FIELD_TYPES.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => setType(t.value)}
                className={cn('flex items-center gap-2 rounded-md border px-3 py-2 text-sm text-left', type === t.value ? 'border-foreground bg-muted' : 'border-border hover:bg-muted/50')}
              >
                <FieldTypeIcon type={t.value} /> {t.label}
              </button>
            ))}
          </div>
          <Textarea placeholder="Description (optional): shown as a hint on the record" value={description} onChange={(e) => setDescription(e.target.value)} className="min-h-16" />
          {isSelect(type) && <p className="text-xs text-muted-foreground">You'll add the options after creating the field.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={create}>Create field</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ArchiveOrDelete({ s, field, compact }) {
  const used = usageOf(s, field)
  if (field.is_archived) {
    return <Button variant="ghost" size="sm" onClick={() => updateField(field.id, { is_archived: false })}><ArchiveRestore className="size-3.5" />{!compact && ' Restore'}</Button>
  }
  return used > 0
    ? <Button variant="ghost" size="sm" onClick={() => updateField(field.id, { is_archived: true })} title={`${used} record(s) hold a value: archive keeps them`}><Archive className="size-3.5" />{!compact && ' Archive'}</Button>
    : <Button variant="ghost" size="sm" className="text-destructive" onClick={() => deleteField(field.id)}><Trash2 className="size-3.5" />{!compact && ' Delete'}</Button>
}

// ─── A: tabs + table + dialog ───────────────────────────────────────────────
function VariantA() {
  const s = useProtoStore()
  const [recordType, setRecordType] = useState('client')
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState(null)
  const editable = canDefine(s)
  const fields = s.fields.filter((f) => f.record_type === recordType)
  const editField = s.fields.find((f) => f.id === editing)
  return (
    <div className="space-y-4 max-w-4xl">
      <div className="flex items-center justify-between">
        <div className="inline-flex rounded-md border border-border p-0.5">
          {RECORD_TYPES.map((r) => (
            <button key={r.value} type="button" onClick={() => setRecordType(r.value)} className={cn('px-3 py-1 text-sm rounded', recordType === r.value ? 'bg-muted font-medium' : 'text-muted-foreground')}>
              {r.label} <span className="text-xs text-muted-foreground">{s.fields.filter((f) => f.record_type === r.value && !f.is_archived).length}</span>
            </button>
          ))}
        </div>
        {editable
          ? <Button size="sm" onClick={() => setCreating(true)}><Plus className="size-3.5" /> New field</Button>
          : <Badge variant="outline"><Lock /> Owner and Admin edit</Badge>}
      </div>
      <div className="rounded-lg border border-border overflow-hidden text-[13px]">
        <div className="grid grid-cols-[1fr_140px_100px_160px] bg-muted/50 text-xs text-muted-foreground border-b border-border">
          <div className="px-3 py-2 border-r border-border">Field</div>
          <div className="px-3 py-2 border-r border-border">Type</div>
          <div className="px-3 py-2 border-r border-border">Filled on</div>
          <div className="px-3 py-2" />
        </div>
        {fields.map((f) => (
          <div key={f.id} className={cn('grid grid-cols-[1fr_140px_100px_160px] items-center border-b border-border/60 last:border-0 h-10', f.is_archived && 'text-muted-foreground')}>
            <button type="button" disabled={!editable} onClick={() => setEditing(f.id)} className="px-3 text-left truncate hover:underline disabled:hover:no-underline">
              {f.label} {f.is_archived && <Badge size="sm" className="ms-1.5">Archived</Badge>}
            </button>
            <div className="px-3 flex items-center gap-1.5"><FieldTypeIcon type={f.type} /> {typeLabel(f.type)}</div>
            <div className="px-3 tabular-nums">{usageOf(s, f)}</div>
            <div className="px-2 flex justify-end gap-0.5">
              {editable && <>
                <Button variant="ghost" size="icon-sm" onClick={() => moveField(f.id, -1)}><ArrowUp className="size-3.5" /></Button>
                <Button variant="ghost" size="icon-sm" onClick={() => moveField(f.id, 1)}><ArrowDown className="size-3.5" /></Button>
                <ArchiveOrDelete s={s} field={f} compact />
              </>}
            </div>
          </div>
        ))}
        {fields.length === 0 && <p className="px-3 py-6 text-sm text-muted-foreground text-center">No fields yet.</p>}
      </div>

      <NewFieldDialog open={creating} onOpenChange={setCreating} recordType={recordType} onCreated={(f) => isSelect(f.type) && setEditing(f.id)} />
      <Dialog open={!!editField} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-lg">
          {editField && <>
            <DialogHeader>
              <DialogTitle>Edit field</DialogTitle>
              <DialogDescription className="flex items-center gap-1.5"><FieldTypeIcon type={editField.type} /> {typeLabel(editField.type)} · key <code>{editField.key}</code></DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <Input value={editField.label} onChange={(e) => updateField(editField.id, { label: e.target.value })} />
              <Textarea placeholder="Description" value={editField.description} onChange={(e) => updateField(editField.id, { description: e.target.value })} className="min-h-16" />
              {isSelect(editField.type) && <><p className="text-sm font-medium">Options</p><OptionsEditor field={editField} /></>}
            </div>
            <DialogFooter><Button onClick={() => setEditing(null)}>Done</Button></DialogFooter>
          </>}
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ─── B: split pane ──────────────────────────────────────────────────────────
function VariantB() {
  const s = useProtoStore()
  const editable = canDefine(s)
  const [selected, setSelected] = useState(s.fields[0]?.id)
  const [creatingFor, setCreatingFor] = useState(null)
  const field = s.fields.find((f) => f.id === selected)
  return (
    <div className="grid grid-cols-[300px_1fr] rounded-lg border border-border overflow-hidden min-h-[560px] max-w-5xl">
      <div className="border-r border-border bg-muted/20 overflow-y-auto">
        {RECORD_TYPES.map((r) => (
          <div key={r.value} className="py-2">
            <div className="flex items-center justify-between px-3 py-1">
              <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{r.label}</span>
              {editable && <Button variant="ghost" size="icon-xs" onClick={() => setCreatingFor(r.value)}><Plus /></Button>}
            </div>
            {s.fields.filter((f) => f.record_type === r.value).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelected(f.id)}
                className={cn('w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left', selected === f.id ? 'bg-muted font-medium' : 'hover:bg-muted/50', f.is_archived && 'text-muted-foreground line-through decoration-muted-foreground/40')}
              >
                <FieldTypeIcon type={f.type} /> <span className="truncate">{f.label}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
      <div className="p-6">
        {field ? (
          <fieldset disabled={!editable} className="space-y-5 max-w-xl">
            {!editable && <Badge variant="outline"><Lock /> Owner and Admin edit</Badge>}
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">{RECORD_TYPES.find((r) => r.value === field.record_type)?.label} field</p>
                <Input value={field.label} onChange={(e) => updateField(field.id, { label: e.target.value })} className="text-lg font-semibold h-10" />
              </div>
              {editable && <ArchiveOrDelete s={s} field={field} />}
            </div>
            <div className="grid grid-cols-3 gap-4 text-sm">
              <div><p className="text-xs text-muted-foreground">Type</p><p className="flex items-center gap-1.5"><FieldTypeIcon type={field.type} /> {typeLabel(field.type)}</p></div>
              <div><p className="text-xs text-muted-foreground">Key</p><code className="text-xs">{field.key}</code></div>
              <div><p className="text-xs text-muted-foreground">Filled on</p><p>{usageOf(s, field)} record(s)</p></div>
            </div>
            <div className="space-y-1.5">
              <p className="text-sm font-medium">Description</p>
              <Textarea value={field.description} onChange={(e) => updateField(field.id, { description: e.target.value })} className="min-h-16" />
            </div>
            {isSelect(field.type) && (
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Options</p>
                <OptionsEditor field={field} />
              </div>
            )}
            {editable && (
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => moveField(field.id, -1)}><ArrowUp className="size-3.5" /> Move up</Button>
                <Button variant="outline" size="sm" onClick={() => moveField(field.id, 1)}><ArrowDown className="size-3.5" /> Move down</Button>
              </div>
            )}
          </fieldset>
        ) : <p className="text-sm text-muted-foreground">Pick a field.</p>}
      </div>
      <NewFieldDialog open={!!creatingFor} onOpenChange={(o) => !o && setCreatingFor(null)} recordType={creatingFor ?? 'client'} onCreated={(f) => setSelected(f.id)} />
    </div>
  )
}

export function FieldDefinitionsPrototype({ variant }) {
  return variant === 'B' ? <VariantB /> : <VariantA />
}
