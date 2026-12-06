import { useState } from 'react'
import { Plus } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { TOOLBAR_CONTROL } from '@/components/ui/toolbar'
import { CustomFieldDialog } from './CustomFieldDialog'
import { FieldTypeIcon } from './FieldTypeIcon'

/**
 * "+ Add column" for a list table's toolbar (#323): ticks the record type's
 * active Custom fields on and off as columns (`columns` from
 * useCustomFieldColumns), and, for those who may define fields, makes a new
 * field that shows as a column at once.
 */
export function AddColumnButton({ recordType, columns, canDefine }) {
  const [creating, setCreating] = useState(false)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className={TOOLBAR_CONTROL}>
            <Plus className="size-3.5" /> Add column
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Custom fields
          </DropdownMenuLabel>
          {columns.fields.map((f) => (
            <DropdownMenuCheckboxItem
              key={f.id}
              checked={columns.shown.includes(f.key)}
              onCheckedChange={(on) => columns.toggle(f.key, on)}
              onSelect={(e) => e.preventDefault()}
            >
              <FieldTypeIcon type={f.type} />
              {f.label}
            </DropdownMenuCheckboxItem>
          ))}
          {columns.fields.length === 0 && (
            <p className="px-2 py-1.5 text-[13px] text-muted-foreground">No fields yet.</p>
          )}
          {canDefine && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setCreating(true)}>
                <Plus className="size-3.5" /> New field
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {canDefine && (
        <CustomFieldDialog
          open={creating}
          onOpenChange={setCreating}
          recordType={recordType}
          onSaved={(f) => f && columns.toggle(f.key, true)}
        />
      )}
    </>
  )
}
