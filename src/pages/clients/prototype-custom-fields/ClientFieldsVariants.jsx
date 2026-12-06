// PROTOTYPE (throwaway, branch prototype/custom-fields): where Custom fields
// live on a Client and how they are edited. Three structurally different
// variants on /clients/:clientId/overview, switched by ?variant=A|B|C.
//   A  Attio-style attribute panel beside Overview, inline edit per row, "+ Add field" from the record
//   B  "About" card on top of Overview, read-only grid, edit all in a side sheet form
//   C  Pinned fields in the page header + a full "Details" table, inline edit, hide empty, archived fields
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, EyeOff, Lock, Pencil, Pin, PinOff, Plus, Settings2 } from 'lucide-react'

import { useVocabularyLabel } from '@/api/vocabularies'
import TierBadge from '@/components/TierBadge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import OverviewTab from '../clientSections/OverviewTab'
import { FieldDisplay, FieldInput, FieldTypeIcon, isEmpty } from './FieldValue'
import {
  FIELD_TYPES, activeFields, addField, canDefine, canWrite, setRole, setValue, setValues, useProtoStore,
} from './store'

export const CLIENT_VARIANTS = [
  { key: 'A', name: 'Attribute panel, inline edit' },
  { key: 'B', name: 'About card, edit in sheet' },
  { key: 'C', name: 'Pinned header + details table' },
]

// ─── shared: the built-in attributes, shown read-only for context ───────────
function useBuiltIns(client) {
  const industry = useVocabularyLabel('industry')
  return [
    { label: 'Industry', node: <span className="text-sm">{industry(client.industry) || '—'}</span> },
    { label: 'Tier', node: client.tier && client.tier !== 'basic' ? <TierBadge tier={client.tier} className="ms-0" /> : <span className="text-sm">—</span> },
    { label: 'Contact', node: <span className="text-sm">{client.contact_name || '—'}</span> },
    { label: 'Email', node: <span className="text-sm truncate">{client.email || '—'}</span> },
    { label: 'Website', node: <span className="text-sm truncate">{client.website || '—'}</span> },
  ]
}

/** Inline-edit cell: click to edit, commit on blur / Enter / pick. */
function InlineValue({ field, value, recordId, writable, className }) {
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
        <FieldDisplay field={field} value={value} emptyLabel={writable ? 'Set a value…' : 'Empty'} />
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
function QuickAddField({ recordType, trigger }) {
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState('')
  const [type, setType] = useState('text')
  const [options, setOptions] = useState('')
  const isSelect = type === 'single_select' || type === 'multi_select'
  const submit = () => {
    if (!label.trim()) return
    addField({
      record_type: recordType, label, type,
      options: isSelect ? options.split(',').map((s) => s.trim()).filter(Boolean).map((l) => ({ label: l })) : [],
    })
    setLabel(''); setOptions(''); setType('text'); setOpen(false)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" className="w-72 space-y-3">
        <p className="text-sm font-medium">New Client field</p>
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
        <p className="text-xs text-muted-foreground">Every Client gets this field. Manage all fields in Settings → Fields.</p>
        <div className="flex justify-end"><Button size="sm" onClick={submit}>Create field</Button></div>
      </PopoverContent>
    </Popover>
  )
}

// ─── A: Attio attribute panel ───────────────────────────────────────────────
function VariantA({ client }) {
  const s = useProtoStore(client.id)
  const values = s.values[String(client.id)] ?? {}
  const writable = canWrite(s)
  const builtIns = useBuiltIns(client)
  const fields = activeFields(s, 'client')
  return (
    <div className="flex gap-6 items-start">
      <div className="flex-1 min-w-0"><OverviewTab client={client} /></div>
      <aside className="w-80 shrink-0 sticky top-4 rounded-lg border border-border bg-card">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <p className="text-sm font-medium">Details</p>
          {!writable && <Badge size="sm" variant="outline"><Lock /> View only</Badge>}
        </div>
        <dl className="px-4 py-2 divide-y divide-border/60">
          {builtIns.map((b) => (
            <div key={b.label} className="grid grid-cols-[110px_1fr] items-center gap-2 py-1.5">
              <dt className="text-xs text-muted-foreground">{b.label}</dt>
              <dd className="min-w-0">{b.node}</dd>
            </div>
          ))}
        </dl>
        <div className="px-4 pt-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Custom fields</div>
        <dl className="px-4 pb-2">
          {fields.map((f) => (
            <div key={f.id} className="grid grid-cols-[110px_1fr] items-start gap-2 py-0.5">
              <dt className="text-xs text-muted-foreground flex items-center gap-1.5 pt-2 min-w-0">
                <FieldTypeIcon type={f.type} className="size-3 shrink-0" />
                <Tooltip>
                  <TooltipTrigger asChild><span className="truncate">{f.label}</span></TooltipTrigger>
                  {f.description && <TooltipContent>{f.description}</TooltipContent>}
                </Tooltip>
              </dt>
              <dd className="min-w-0">
                <InlineValue field={f} value={values[f.key]} recordId={client.id} writable={writable} />
              </dd>
            </div>
          ))}
        </dl>
        {canDefine(s) && (
          <div className="px-4 pb-3">
            <QuickAddField
              recordType="client"
              trigger={<Button variant="ghost" size="sm" className="h-7 px-1.5 -mx-1.5 text-muted-foreground"><Plus className="size-3.5" /> Add field</Button>}
            />
          </div>
        )}
      </aside>
    </div>
  )
}

// ─── B: About card + sheet form ─────────────────────────────────────────────
function VariantB({ client }) {
  const s = useProtoStore(client.id)
  const values = s.values[String(client.id)] ?? {}
  const writable = canWrite(s)
  const fields = activeFields(s, 'client')
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState({})
  const filled = fields.filter((f) => !isEmpty(values[f.key]) || f.type === 'checkbox')
  const emptyCount = fields.length - filled.length
  const startEdit = () => { setDraft({ ...values }); setOpen(true) }
  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-border bg-card">
        <div className="flex items-center justify-between px-5 py-3 border-b border-border">
          <div>
            <p className="text-sm font-medium">About {client.name}</p>
            <p className="text-xs text-muted-foreground">Fields your agency tracks for every Client.</p>
          </div>
          <div className="flex items-center gap-2">
            {canDefine(s) && (
              <Button variant="ghost" size="sm" asChild className="text-muted-foreground">
                <Link to="/settings?tab=fields"><Settings2 className="size-3.5" /> Manage fields</Link>
              </Button>
            )}
            {writable
              ? <Button variant="outline" size="sm" onClick={startEdit}><Pencil className="size-3.5" /> Edit</Button>
              : <Badge size="sm" variant="outline"><Lock /> View only</Badge>}
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4 px-5 py-4">
          {filled.map((f) => (
            <div key={f.id} className={cn('space-y-1 min-w-0', f.type === 'long_text' && 'col-span-2')}>
              <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{f.label}</p>
              <FieldDisplay field={f} value={values[f.key]} />
            </div>
          ))}
        </div>
        {emptyCount > 0 && (
          <p className="px-5 pb-3 text-xs text-muted-foreground">
            {emptyCount} empty field{emptyCount === 1 ? '' : 's'} hidden.{writable && <> <button className="underline" onClick={startEdit}>Fill them in</button></>}
          </p>
        )}
      </section>

      <OverviewTab client={client} />

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="sm:max-w-md flex flex-col">
          <SheetHeader>
            <SheetTitle>Edit details</SheetTitle>
            <SheetDescription>Custom fields for {client.name}. None are required.</SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-4 space-y-4">
            {fields.map((f) => (
              <div key={f.id} className="space-y-1.5">
                <label className="text-sm font-medium flex items-center gap-1.5"><FieldTypeIcon type={f.type} /> {f.label}</label>
                {f.description && <p className="text-xs text-muted-foreground">{f.description}</p>}
                <FieldInput field={f} value={draft[f.key]} onChange={(v) => setDraft((d) => ({ ...d, [f.key]: v }))} />
              </div>
            ))}
          </div>
          <SheetFooter className="flex-row justify-end">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => { setValues(client.id, Object.fromEntries(fields.map((f) => [f.key, draft[f.key]]))); setOpen(false) }}>Save</Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  )
}

// ─── C: pinned header strip + full details table ────────────────────────────
function VariantC({ client }) {
  const s = useProtoStore(client.id)
  const values = s.values[String(client.id)] ?? {}
  const writable = canWrite(s)
  const builtIns = useBuiltIns(client)
  const fields = activeFields(s, 'client')
  const archived = s.fields.filter((f) => f.record_type === 'client' && f.is_archived && !isEmpty(values[f.key]))
  const [pinned, setPinned] = useState(['contract_value', 'renewal_date', 'brand_voice'])
  const [hideEmpty, setHideEmpty] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const shown = hideEmpty ? fields.filter((f) => !isEmpty(values[f.key])) : fields
  const togglePin = (k) => setPinned((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k].slice(-4)))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-stretch rounded-lg border border-border divide-x divide-border bg-card">
        {fields.filter((f) => pinned.includes(f.key)).map((f) => (
          <div key={f.id} className="px-4 py-2.5 min-w-40">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1"><FieldTypeIcon type={f.type} className="size-3" /> {f.label}</p>
            <InlineValue field={f} value={values[f.key]} recordId={client.id} writable={writable} />
          </div>
        ))}
        <div className="px-4 py-2.5 flex items-center text-xs text-muted-foreground">
          <Pin className="size-3 mr-1" /> Pin up to 4 from Details
        </div>
      </div>

      <OverviewTab client={client} />

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Details</h2>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-muted-foreground"><Switch checked={hideEmpty} onCheckedChange={setHideEmpty} /> Hide empty</label>
            {canDefine(s) && (
              <QuickAddField recordType="client" trigger={<Button variant="outline" size="sm"><Plus className="size-3.5" /> Add field</Button>} />
            )}
          </div>
        </div>
        <div className="rounded-lg border border-border overflow-hidden text-[13px]">
          <div className="grid grid-cols-[220px_1fr_40px] bg-muted/50 text-xs text-muted-foreground border-b border-border">
            <div className="px-3 py-2 border-r border-border">Field</div><div className="px-3 py-2">Value</div><div />
          </div>
          {builtIns.map((b) => (
            <div key={b.label} className="grid grid-cols-[220px_1fr_40px] border-b border-border/60 min-h-10 items-center">
              <div className="px-3 border-r border-border h-full flex items-center text-muted-foreground">{b.label}</div>
              <div className="px-3">{b.node}</div>
              <div className="flex justify-center"><Lock className="size-3 text-muted-foreground/50" /></div>
            </div>
          ))}
          {shown.map((f) => (
            <div key={f.id} className="group grid grid-cols-[220px_1fr_40px] border-b border-border/60 last:border-0 min-h-10 items-center">
              <div className="px-3 border-r border-border h-full flex items-center gap-2 text-muted-foreground"><FieldTypeIcon type={f.type} /> {f.label}</div>
              <div className="px-3 py-1"><InlineValue field={f} value={values[f.key]} recordId={client.id} writable={writable} /></div>
              <button type="button" onClick={() => togglePin(f.key)} className="flex justify-center opacity-0 group-hover:opacity-100">
                {pinned.includes(f.key) ? <PinOff className="size-3.5 text-muted-foreground" /> : <Pin className="size-3.5 text-muted-foreground" />}
              </button>
            </div>
          ))}
        </div>
        {archived.length > 0 && (
          <div>
            <button type="button" onClick={() => setShowArchived((v) => !v)} className="text-xs text-muted-foreground flex items-center gap-1">
              <ChevronDown className={cn('size-3 transition-transform', !showArchived && '-rotate-90')} />
              <EyeOff className="size-3" /> {archived.length} archived field{archived.length === 1 ? '' : 's'} with a value
            </button>
            {showArchived && archived.map((f) => (
              <div key={f.id} className="grid grid-cols-[220px_1fr] text-[13px] mt-2 text-muted-foreground">
                <span className="px-3">{f.label}</span><FieldDisplay field={f} value={values[f.key]} />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

/** Role toggle + raw state so each action's effect is visible. */
export function ProtoStatePanel({ recordId }) {
  const s = useProtoStore(recordId)
  const [open, setOpen] = useState(false)
  return (
    <div className="fixed bottom-5 right-5 z-[100] w-80 rounded-lg border border-dashed border-orange-400 bg-background/95 shadow-xl text-xs">
      <div className="flex items-center justify-between px-3 py-2">
        <span className="font-semibold text-orange-600">PROTOTYPE state</span>
        <div className="flex items-center gap-1">
          {['owner', 'admin', 'member'].map((r) => (
            <button key={r} type="button" onClick={() => setRole(r)} className={cn('rounded px-1.5 py-0.5 capitalize', s.role === r ? 'bg-foreground text-background' : 'hover:bg-muted')}>{r}</button>
          ))}
          <button type="button" onClick={() => setOpen((o) => !o)} className="ml-1 rounded px-1.5 py-0.5 hover:bg-muted">{open ? 'hide' : 'json'}</button>
        </div>
      </div>
      {open && (
        <pre className="max-h-72 overflow-auto border-t border-border px-3 py-2 text-[10px] leading-snug">
          {JSON.stringify({ role: s.role, custom_fields: recordId != null ? s.values[String(recordId)] : undefined, definitions: s.fields.map((f) => `${f.record_type}.${f.key} (${f.type})${f.is_archived ? ' archived' : ''}`) }, null, 1)}
        </pre>
      )}
    </div>
  )
}

export function ClientFieldsPrototype({ client, variant }) {
  if (variant === 'B') return <VariantB client={client} />
  if (variant === 'C') return <VariantC client={client} />
  return <VariantA client={client} />
}
