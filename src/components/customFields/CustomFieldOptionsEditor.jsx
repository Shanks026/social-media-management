import { useState } from 'react'
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import {
  useAddCustomFieldOption,
  useArchiveCustomFieldOption,
  useCustomFieldOptionUsage,
  useDeleteCustomFieldOption,
  useRenameCustomFieldOption,
  useReorderCustomFieldOptions,
  useRestoreCustomFieldOption,
  useSetCustomFieldOptionColor,
} from '@/api/customFields'
import { VOCABULARY_COLORS } from '@/lib/domain/vocabularies'
import { toneClasses } from '@/lib/statusTone'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select'

const showError = (err) => toast.error(err.message || 'Something went wrong')
const colorName = (c) => c.charAt(0).toUpperCase() + c.slice(1)

function OptionRow({ option, first, last, inUse, onMove }) {
  const [label, setLabel] = useState(option.label)
  const rename = useRenameCustomFieldOption({ onError: (err) => { setLabel(option.label); showError(err) } })
  const recolour = useSetCustomFieldOptionColor({ onError: showError })
  const archive = useArchiveCustomFieldOption({ onError: showError })
  const restore = useRestoreCustomFieldOption({ onError: showError })
  const remove = useDeleteCustomFieldOption({ onError: showError })

  const saveLabel = () => {
    const next = label.trim()
    if (!next) setLabel(option.label)
    else if (next !== option.label) rename.mutate({ id: option.id, label: next })
  }

  return (
    <div className={cn('flex items-center gap-1.5', option.is_archived && 'opacity-60')}>
      <Select value={option.color ?? 'slate'} onValueChange={(color) => recolour.mutate({ id: option.id, color })}>
        <SelectTrigger aria-label={`Colour of ${option.label}`} className="h-8 w-12 shrink-0 px-2">
          <span className={cn('size-3 rounded-full', toneClasses(option.color ?? 'slate').dot)} />
        </SelectTrigger>
        <SelectContent>
          {VOCABULARY_COLORS.map((c) => (
            <SelectItem key={c} value={c}>
              <span className={cn('inline-block size-3 rounded-full', toneClasses(c).dot)} /> {colorName(c)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input
        aria-label={`Option ${option.label}`}
        value={label}
        maxLength={80}
        onChange={(e) => setLabel(e.target.value)}
        onBlur={saveLabel}
        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())}
        className="h-8 text-[13px]"
      />
      {option.is_archived ? (
        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Restore ${option.label}`} onClick={() => restore.mutate(option.id)}>
          <ArchiveRestore className="size-3.5" />
        </Button>
      ) : (
        <>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${option.label} up`} disabled={first} onClick={() => onMove(-1)}>
            <ArrowUp className="size-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${option.label} down`} disabled={last} onClick={() => onMove(1)}>
            <ArrowDown className="size-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Archive ${option.label}`} onClick={() => archive.mutate(option.id)}>
            <Archive className="size-3.5" />
          </Button>
        </>
      )}
      {/* An option records hold is archived, not deleted (vocabulary_value_in_use). */}
      {!inUse && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Delete ${option.label}`}
          className="text-destructive hover:text-destructive"
          onClick={() => remove.mutate(option.id)}
        >
          <Trash2 className="size-3.5" />
        </Button>
      )}
    </div>
  )
}

/**
 * The options of a single or multi select field (#321): Vocabulary values with
 * a Label, a colour and a position. Each change saves on its own.
 */
export function CustomFieldOptionsEditor({ field }) {
  const [label, setLabel] = useState('')
  const { data: usage } = useCustomFieldOptionUsage()
  const add = useAddCustomFieldOption({ onSuccess: () => setLabel(''), onError: showError })
  const reorder = useReorderCustomFieldOptions({ onError: showError })

  const options = field.options ?? []
  const active = options.filter((o) => !o.is_archived)
  const ordered = [...active, ...options.filter((o) => o.is_archived)]

  const move = (option, step) => {
    const ids = active.map((o) => o.id)
    const i = ids.indexOf(option.id)
    const j = i + step
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    reorder.mutate(ids)
  }

  const submit = () => {
    if (label.trim()) add.mutate({ fieldId: field.id, label })
  }

  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">Options</p>
      {ordered.map((o) => (
        <OptionRow
          key={o.id}
          option={o}
          first={active[0]?.id === o.id}
          last={active.at(-1)?.id === o.id}
          inUse={usage?.inUse(field.id, o.key) ?? true}
          onMove={(step) => move(o, step)}
        />
      ))}
      <div className="flex gap-1.5">
        <Input
          aria-label="New option"
          placeholder="Add an option"
          value={label}
          maxLength={80}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), submit())}
          className="h-8 text-[13px]"
        />
        <Button type="button" variant="outline" size="sm" className="h-8" disabled={!label.trim() || add.isPending} onClick={submit}>
          Add
        </Button>
      </div>
    </div>
  )
}
