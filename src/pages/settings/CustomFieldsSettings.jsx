import { useState } from 'react'
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Database, Lock, MoreHorizontal, Plus, Tag, Trash2, Type } from 'lucide-react'
import { toast } from 'sonner'

import { usePermissions } from '@/api/usePermissions'
import { useSubscription } from '@/api/useSubscription'
import {
  useCustomFields,
  useCustomFieldUsage,
  useArchiveCustomField,
  useRestoreCustomField,
  useDeleteCustomField,
  useReorderCustomFields,
} from '@/api/customFields'
import { CUSTOM_FIELD_RECORD_TYPES, activeFields, fieldType } from '@/lib/domain/customFields'
import { CustomFieldDialog } from '@/components/customFields/CustomFieldDialog'
import { FieldTypeIcon } from '@/components/customFields/FieldTypeIcon'
import { CustomTable } from '@/components/CustomTable'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const showError = (err) => toast.error(err.message || 'Something went wrong')

function RecordTypeTab({ recordType }) {
  const { data: fields = [] } = useCustomFields(recordType.value)
  return (
    <TabsTrigger value={recordType.value}>
      {recordType.label}
      <span className="text-xs text-muted-foreground tabular-nums">{activeFields(fields).length}</span>
    </TabsTrigger>
  )
}

/**
 * Settings → Fields (spec #317, ADR 0014): the workspace's Custom fields per
 * record type. An Owner or Admin defines, renames, describes, reorders,
 * archives, restores and deletes them on a Plan with Custom fields; a Member
 * reads them; a Plan without them shows the fields locked. The database
 * enforces all of it.
 */
export default function CustomFieldsSettings() {
  const { isAdmin } = usePermissions()
  const { data: sub } = useSubscription()
  const hasPlan = !!sub?.custom_fields
  const canEdit = isAdmin && hasPlan

  const [recordType, setRecordType] = useState('client')
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState(null)

  const { data: fields = [], isLoading, error } = useCustomFields(recordType)
  const { data: usage } = useCustomFieldUsage()
  const filledOn = (f) => usage?.count(f.id) ?? 0
  const archive = useArchiveCustomField({ onError: showError })
  const restore = useRestoreCustomField({ onError: showError })
  const remove = useDeleteCustomField({ onSuccess: () => toast.success('Field deleted'), onError: showError })
  const reorder = useReorderCustomFields({ onError: showError })

  const ordered = [...activeFields(fields), ...fields.filter((f) => f.is_archived)]
  const active = activeFields(fields)
  const move = (f, step) => {
    const ids = active.map((x) => x.id)
    const i = ids.indexOf(f.id)
    const j = i + step
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    reorder.mutate(ids)
  }

  const columns = [
    {
      header: 'Field',
      icon: Tag,
      render: (f) => (
        <div className="flex min-w-0 items-center gap-2">
          {canEdit ? (
            <button
              type="button"
              onClick={() => setEditing(f)}
              className="truncate font-medium text-foreground hover:underline underline-offset-2"
            >
              {f.label}
            </button>
          ) : (
            <span className="truncate font-medium text-foreground">{f.label}</span>
          )}
          {f.is_archived && <Badge size="sm">Archived</Badge>}
          {f.description && <span className="truncate text-muted-foreground">{f.description}</span>}
        </div>
      ),
    },
    {
      header: 'Type',
      icon: Type,
      width: '170px',
      render: (f) => (
        <span className="flex items-center gap-1.5">
          <FieldTypeIcon type={f.type} /> {fieldType(f.type).label}
        </span>
      ),
    },
    {
      header: 'Filled on',
      icon: Database,
      width: '110px',
      align: 'right',
      render: (f) => (filledOn(f) > 0 ? filledOn(f) : null),
    },
    ...(canEdit
      ? [{
          header: '',
          width: '130px',
          render: (f) =>
            f.is_archived ? (
              <div className="flex justify-end">
                <Button variant="ghost" size="sm" aria-label={`Restore ${f.label}`} onClick={() => restore.mutate(f.id)}>
                  <ArchiveRestore className="size-3.5" /> Restore
                </Button>
              </div>
            ) : (
              <div className="flex items-center justify-end gap-0.5">
                <Button variant="ghost" size="icon-sm" aria-label={`Move ${f.label} up`} disabled={active[0]?.id === f.id} onClick={() => move(f, -1)}>
                  <ArrowUp className="size-3.5" />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={`Move ${f.label} down`} disabled={active.at(-1)?.id === f.id} onClick={() => move(f, 1)}>
                  <ArrowDown className="size-3.5" />
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`${f.label} actions`}>
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => archive.mutate(f.id)}>
                      <Archive className="mr-2 size-4" /> Archive
                    </DropdownMenuItem>
                    {/* A field records hold is archived, not deleted (custom_field_in_use). */}
                    {filledOn(f) === 0 && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => remove.mutate(f.id)} className="text-destructive focus:text-destructive">
                          <Trash2 className="mr-2 size-4" /> Delete
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ),
        }]
      : []),
  ]

  return (
    <div className="max-w-4xl space-y-4">
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-foreground">Custom fields</h2>
        <p className="text-sm text-muted-foreground">
          Fields your agency tracks on every Client, Prospect or Deliverable, beyond the ones Tercero provides.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={recordType} onValueChange={setRecordType}>
          <TabsList>
            {CUSTOM_FIELD_RECORD_TYPES.map((r) => <RecordTypeTab key={r.value} recordType={r} />)}
          </TabsList>
        </Tabs>

        {isAdmin && hasPlan && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-3.5" /> New field
          </Button>
        )}
        {isAdmin && !hasPlan && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span>
                <Button size="sm" disabled className="cursor-not-allowed opacity-50">
                  <Plus className="size-3.5" /> New field <Lock size={12} className="ml-0.5" />
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>Available on Velocity & Quantum</TooltipContent>
          </Tooltip>
        )}
      </div>

      {!hasPlan && (
        <p className="flex items-center gap-2 rounded-md border border-border/60 bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          <Lock className="size-3.5" /> <span>Available on Velocity & Quantum</span>
        </p>
      )}
      {hasPlan && !isAdmin && (
        <p className="text-sm text-muted-foreground">Owners and Admins manage fields.</p>
      )}

      {error ? (
        <p className="text-sm text-destructive">Couldn't load the fields. {error.message}</p>
      ) : isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : (
        <CustomTable columns={columns} data={ordered} emptyMessage="No fields yet." />
      )}

      <CustomFieldDialog open={creating} onOpenChange={setCreating} recordType={recordType} />
      <CustomFieldDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} field={editing} />
    </div>
  )
}
