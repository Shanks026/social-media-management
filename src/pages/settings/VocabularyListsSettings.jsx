import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { Archive, ArchiveRestore, GripVertical, Lock, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { usePermissions } from '@/api/usePermissions'
import {
  useVocabularies,
  useVocabularyUsage,
  useAddVocabularyValue,
  useRenameVocabularyValue,
  useReorderVocabularyValues,
  useSetVocabularyColor,
  useSetVocabularyConfidentialDefault,
  useArchiveVocabularyValue,
  useRestoreVocabularyValue,
  useDeleteVocabularyValue,
} from '@/api/vocabularies'
import {
  VOCABULARIES,
  VOCABULARY_COLORS,
  ANCHOR_LABELS,
  vocabularyMeta,
  canRenameValue,
  canAddTo,
  canMoveValue,
  moveId,
} from '@/lib/domain/vocabularies'
import { toneClasses } from '@/lib/statusTone'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const labelSchema = z.object({
  label: z.string().trim().min(1, 'Enter a name.').max(80, 'Keep it under 80 characters.'),
})

const colorName = (c) => c.charAt(0).toUpperCase() + c.slice(1)
const showError = (err) => toast.error(err.message || 'Something went wrong')

/**
 * Settings → Lists: the workspace's Vocabularies (ADR 0014, spec #301). An
 * Owner or Admin adds, renames, reorders (drag), recolours, archives,
 * restores and deletes values; a Member reads them. The database enforces
 * every rule; this mirrors them: System values show a lock and no archive or
 * delete, the Internal industry and tier no rename, and delete appears only
 * for a value no record uses. A minimal editor; Phase D restyles it.
 */
export default function VocabularyListsSettings() {
  const { isAdmin: canEdit } = usePermissions()
  const [selected, setSelected] = useState(VOCABULARIES[0].name)
  const meta = vocabularyMeta(selected)
  const { data: vocabularies, isLoading, error } = useVocabularies()
  const { data: usage } = useVocabularyUsage({ enabled: canEdit })

  const groups = meta.anchors.length
    ? meta.anchors.map((anchor) => ({ key: anchor, title: ANCHOR_LABELS[anchor], anchor }))
    : [{ key: 'all', title: meta.label, anchor: undefined }]
  const archived = vocabularies?.values(selected).filter((v) => v.is_archived) ?? []

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-2xl font-normal tracking-tight bricolage">Lists</h2>
        <p className="text-sm text-muted-foreground font-normal">
          The choices your team picks from. Renaming a value keeps every record that uses it.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Select value={selected} onValueChange={setSelected}>
          <SelectTrigger size="sm" className="w-56" aria-label="List">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {VOCABULARIES.map((v) => (
              <SelectItem key={v.name} value={v.name}>
                {v.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!canEdit && (
          <p className="text-sm text-muted-foreground">View only: Owners and Admins edit these lists.</p>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-9 w-full max-w-2xl" />
          ))}
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">Could not load the lists.</p>
      ) : (
        <div className="max-w-2xl space-y-6">
          {groups.map((group) => (
            <ValueGroup
              key={`${selected}:${group.key}`}
              title={group.title}
              vocabulary={selected}
              anchor={group.anchor}
              values={vocabularies.active(selected, group.anchor)}
              meta={meta}
              canEdit={canEdit}
              usage={usage}
            />
          ))}
          {archived.length > 0 && (
            <GroupFrame title="Archived" id={`${selected}-archived`}>
              {archived.map((value) => (
                <ValueRow key={value.id} value={value} meta={meta} canEdit={canEdit} usage={usage} />
              ))}
            </GroupFrame>
          )}
        </div>
      )}
    </section>
  )
}

function GroupFrame({ title, id, children, footer }) {
  const headingId = `vocabulary-group-${id}`
  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <h3 id={headingId} className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {title}
      </h3>
      <ul className="divide-y divide-border rounded-md border border-border">{children}</ul>
      {footer}
    </section>
  )
}

function ValueGroup({ title, vocabulary, anchor, values, meta, canEdit, usage }) {
  const reorder = useReorderVocabularyValues({ onError: showError })
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor),
  )

  function handleDragEnd({ active, over }) {
    if (!over) return
    const ids = values.map((v) => v.id)
    const next = moveId(ids, active.id, over.id)
    if (next !== ids) reorder.mutate(next)
  }

  return (
    <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
      <GroupFrame
        title={title}
        id={`${vocabulary}-${anchor ?? 'all'}`}
        footer={canEdit && canAddTo(meta, anchor) && <AddValueForm vocabulary={vocabulary} anchor={anchor} title={title} />}
      >
        {values.length === 0 && (
          <li className="px-3 py-2 text-sm text-muted-foreground">No values yet.</li>
        )}
        {values.map((value, index) => (
          <SortableValueRow
            key={value.id}
            value={value}
            meta={meta}
            canEdit={canEdit}
            usage={usage}
            acceptsDrop={!leadsLocked(values, index, meta)}
          />
        ))}
      </GroupFrame>
    </DndContext>
  )
}

function AddValueForm({ vocabulary, anchor, title }) {
  const form = useForm({ resolver: zodResolver(labelSchema), defaultValues: { label: '' } })
  const add = useAddVocabularyValue({
    onSuccess: () => form.reset({ label: '' }),
    onError: showError,
  })

  return (
    <Form {...form}>
      <form
        noValidate
        className="flex items-start gap-2"
        onSubmit={form.handleSubmit(({ label }) => add.mutate({ vocabulary, anchor, label }))}
      >
        <FormField
          control={form.control}
          name="label"
          render={({ field }) => (
            <FormItem className="flex-1 gap-1">
              <FormLabel className="sr-only">{`New ${title} value`}</FormLabel>
              <FormControl>
                <Input {...field} placeholder="Add a value" className="h-8" disabled={add.isPending} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" size="sm" variant="outline" disabled={add.isPending}>
          Add
        </Button>
      </form>
    </Form>
  )
}

// Locked values at the top of a section (Proposal sent) stay first: nothing
// can be dropped onto them.
function leadsLocked(values, index, meta) {
  return values.slice(0, index + 1).every((v) => !canMoveValue(meta, v))
}

// A row inside a group's DndContext: drag by its handle, drop on another row.
// A locked System value (Prospect stages) has no handle; one leading its
// section takes no drops either.
function SortableValueRow({ value, canEdit, meta, acceptsDrop = true, ...props }) {
  const movable = canMoveValue(meta, value)
  const drag = useDraggable({ id: value.id, disabled: !canEdit || !movable })
  const drop = useDroppable({ id: value.id, disabled: !acceptsDrop })
  return (
    <ValueRow value={value} canEdit={canEdit} meta={meta} drag={movable ? drag : undefined} drop={drop} {...props} />
  )
}

function ValueRow({ value, meta, canEdit, usage, drag, drop }) {
  const [renaming, setRenaming] = useState(false)
  const sortable = !!drag

  const archive = useArchiveVocabularyValue({ onError: showError })
  const restore = useRestoreVocabularyValue({ onError: showError })
  const remove = useDeleteVocabularyValue({ onError: showError })
  const recolor = useSetVocabularyColor({ onError: showError })
  const setConfidential = useSetVocabularyConfidentialDefault({ onError: showError })

  const inUse = usage ? usage.inUse(value.vocabulary, value.key) : true
  const style = drag?.transform
    ? { transform: `translate3d(${drag.transform.x}px, ${drag.transform.y}px, 0)`, zIndex: 10 }
    : undefined

  return (
    <li
      ref={(node) => {
        drag?.setNodeRef(node)
        drop?.setNodeRef(node)
      }}
      style={style}
      className={cn(
        'flex min-h-10 items-center gap-2 bg-background px-2 py-1 text-sm',
        drag?.isDragging && 'opacity-60',
        drop?.isOver && !drag?.isDragging && 'bg-muted/60',
      )}
    >
      {sortable && canEdit ? (
        <button
          type="button"
          aria-label={`Reorder ${value.label}`}
          className="cursor-grab touch-none text-muted-foreground hover:text-foreground"
          {...drag.attributes}
          {...drag.listeners}
        >
          <GripVertical className="size-3.5" />
        </button>
      ) : (
        <span className="w-3.5" />
      )}

      <div className="flex min-w-0 flex-1 items-center gap-2">
        {renaming ? (
          <RenameForm value={value} onDone={() => setRenaming(false)} />
        ) : meta.colors && value.color ? (
          <Badge tone={value.color}>{value.label}</Badge>
        ) : (
          <span className="truncate">{value.label}</span>
        )}
        {value.is_system && (
          <Lock role="img" aria-label="System value" className="size-3 shrink-0 text-muted-foreground" />
        )}
      </div>

      {meta.confidential && (
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Switch
            checked={value.confidential_by_default}
            disabled={!canEdit || setConfidential.isPending}
            onCheckedChange={(checked) => setConfidential.mutate({ id: value.id, confidentialByDefault: checked })}
            aria-label={`Confidential by default: ${value.label}`}
          />
          Confidential
        </label>
      )}

      {meta.colors && canEdit && (
        <Select value={value.color ?? undefined} onValueChange={(color) => recolor.mutate({ id: value.id, color })}>
          <SelectTrigger size="sm" className="h-7 w-28" aria-label={`Colour of ${value.label}`}>
            <SelectValue placeholder="Colour" />
          </SelectTrigger>
          <SelectContent>
            {VOCABULARY_COLORS.map((color) => (
              <SelectItem key={color} value={color}>
                <span className={cn('size-2 rounded-full', toneClasses(color)?.dot)} aria-hidden />
                {colorName(color)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {canEdit && !renaming && (
        <div className="flex items-center">
          {canRenameValue(value) && (
            <RowAction label={`Rename ${value.label}`} icon={Pencil} onClick={() => setRenaming(true)} />
          )}
          {!value.is_system && !value.is_archived && (
            <RowAction label={`Archive ${value.label}`} icon={Archive} onClick={() => archive.mutate(value.id)} />
          )}
          {value.is_archived && (
            <RowAction label={`Restore ${value.label}`} icon={ArchiveRestore} onClick={() => restore.mutate(value.id)} />
          )}
          {!value.is_system && !inUse && (
            <RowAction label={`Delete ${value.label}`} icon={Trash2} onClick={() => remove.mutate(value.id)} />
          )}
        </div>
      )}
    </li>
  )
}

function RowAction({ label, icon: Icon, onClick }) {
  return (
    <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={label} title={label} onClick={onClick}>
      <Icon className="size-3.5" />
    </Button>
  )
}

function RenameForm({ value, onDone }) {
  const form = useForm({ resolver: zodResolver(labelSchema), defaultValues: { label: value.label } })
  const rename = useRenameVocabularyValue({ onSuccess: onDone, onError: showError })

  return (
    <Form {...form}>
      <form
        noValidate
        className="flex flex-1 items-start gap-2"
        onSubmit={form.handleSubmit(({ label }) => {
          if (label === value.label) onDone()
          else rename.mutate({ id: value.id, label })
        })}
      >
        <FormField
          control={form.control}
          name="label"
          render={({ field }) => (
            <FormItem className="flex-1 gap-1">
              <FormLabel className="sr-only">Label</FormLabel>
              <FormControl>
                <Input {...field} autoFocus className="h-7" disabled={rename.isPending} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" size="sm" className="h-7" disabled={rename.isPending}>
          Save
        </Button>
        <Button type="button" size="sm" variant="ghost" className="h-7" onClick={onDone}>
          Cancel
        </Button>
      </form>
    </Form>
  )
}
