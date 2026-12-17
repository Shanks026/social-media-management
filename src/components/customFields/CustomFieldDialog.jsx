import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'

import { useCreateCustomField, useCustomFields, useUpdateCustomField } from '@/api/customFields'
import { CUSTOM_FIELD_TYPES, fieldType, isSelectType, recordTypeMeta } from '@/lib/domain/customFields'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { FieldTypeIcon } from './FieldTypeIcon'
import { CustomFieldOptionsEditor } from './CustomFieldOptionsEditor'

const schema = z.object({
  label: z.string().trim().min(1, 'Enter a name.').max(80, 'Keep it under 80 characters.'),
  type: z.string(),
  description: z.string().max(500, 'Keep it under 500 characters.'),
})

const showError = (err) => toast.error(err.message || 'Something went wrong')

/**
 * Creates a Custom field of `recordType`, or edits `field` (name and
 * description; its type never changes; a select field's options). Used by
 * Settings → Fields and by "+ Add field" on a record. A new select field goes
 * straight on to its options.
 */
export function CustomFieldDialog({ open, onOpenChange, recordType, field, onSaved }) {
  // A select field just created stays open here for its options.
  const [created, setCreated] = useState(null)
  const target = field ?? created
  const editing = !!target
  // The live field, so its options follow each change.
  const { data: fields = [] } = useCustomFields(target?.record_type ?? recordType)
  const current = (target && fields.find((f) => f.id === target.id)) ?? target
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { label: '', type: 'text', description: '' },
  })

  useEffect(() => {
    if (open) {
      form.reset({ label: field?.label ?? '', type: field?.type ?? 'text', description: field?.description ?? '' })
    }
  }, [open, field, form])

  const changeOpen = (next) => {
    if (!next) setCreated(null)
    onOpenChange(next)
  }
  const done = (saved) => {
    changeOpen(false)
    onSaved?.(saved)
  }
  const create = useCreateCustomField({
    onSuccess: (saved) => {
      if (isSelectType(saved.type)) setCreated(saved)
      else done(saved)
    },
    onError: showError,
  })
  const update = useUpdateCustomField({ onSuccess: () => done(target), onError: showError })
  const pending = create.isPending || update.isPending

  const submit = form.handleSubmit(({ label, type, description }) => {
    if (editing) update.mutate({ id: target.id, label, description })
    else create.mutate({ recordType, label, type, description })
  })

  const noun = recordTypeMeta(target?.record_type ?? recordType).noun

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit field' : `New ${noun} field`}</DialogTitle>
          <DialogDescription>
            {editing ? `Every ${noun} shows this field.` : `Every ${noun} gets this field. Its type can't change later.`}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={submit} className="space-y-4">
            <FormField
              control={form.control}
              name="label"
              render={({ field: input }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl><Input autoFocus placeholder="Renewal date" {...input} /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {editing ? (
              <div className="space-y-1">
                <p className="text-sm font-medium">Type</p>
                <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <FieldTypeIcon type={target.type} /> {fieldType(target.type).label}
                </p>
              </div>
            ) : (
              <FormField
                control={form.control}
                name="type"
                render={({ field: input }) => (
                  <FormItem>
                    <FormLabel>Type</FormLabel>
                    <div role="radiogroup" aria-label="Type" className="grid grid-cols-3 gap-2">
                      {CUSTOM_FIELD_TYPES.map((t) => (
                        <button
                          key={t.value}
                          type="button"
                          role="radio"
                          aria-checked={input.value === t.value}
                          onClick={() => input.onChange(t.value)}
                          className={cn(
                            'flex items-center gap-2 rounded-md border px-3 py-2 text-left text-[13px] transition-colors',
                            input.value === t.value ? 'border-foreground bg-muted' : 'border-border hover:bg-muted/50',
                          )}
                        >
                          <FieldTypeIcon type={t.value} /> {t.label}
                        </button>
                      ))}
                    </div>
                  </FormItem>
                )}
              />
            )}

            <FormField
              control={form.control}
              name="description"
              render={({ field: input }) => (
                <FormItem>
                  <FormLabel>Description</FormLabel>
                  <FormControl>
                    <Textarea placeholder="Optional: shown as a hint beside the field" className="min-h-16" {...input} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {editing && isSelectType(target.type) && <CustomFieldOptionsEditor field={current} />}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => changeOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={pending}>{editing ? 'Save' : 'Create field'}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
