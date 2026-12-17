import { useWorkspaceMoney } from '@/api/useWorkspaceMoney'
import { useEffect, useMemo, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { format, parseISO } from 'date-fns'
import { FileText, Pencil } from 'lucide-react'
import { toast } from 'sonner'

// API
import { useCreateRecurringInvoice, useUpdateRecurringInvoice } from '@/api/invoices'
import { useClients } from '@/api/clients'

// UI Components
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Form, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  InvoiceCategorySelect,
  InvoiceClientSelect,
  InvoiceDateField,
  PaymentTermsSelect,
} from '@/components/invoices/InvoiceFields'

const BILLING_CYCLES = ['MONTHLY', 'QUARTERLY', 'YEARLY']

const schema = z.object({
  isActive: z.boolean(),
  clientId: z.string().min(1, 'Pick a client'),
  description: z.string().trim().min(1, 'Describe the line item'),
  amount: z.coerce.number().positive('Enter an amount above 0'),
  category: z.string().min(1, 'Pick a category'),
  billingCycle: z.enum(BILLING_CYCLES),
  nextInvoiceDate: z
    .date()
    .nullable()
    .refine((d) => !!d, 'Pick the next invoice date'),
  paymentTerms: z.string(),
  notes: z.string(),
})

function createValues(clientId) {
  return {
    isActive: true,
    clientId: clientId || '',
    description: '',
    amount: '',
    category: 'other_income', // a System value: always there, never archived
    billingCycle: 'MONTHLY',
    nextInvoiceDate: new Date(),
    paymentTerms: '',
    notes: '',
  }
}

// parseISO reads the stored calendar day as local midnight (new Date() would
// read UTC midnight and show the day before west of UTC).
function valuesFromTemplate(template) {
  return {
    isActive: template.is_active ?? true,
    clientId: template.client_id || '',
    description: template.description || '',
    amount: template.amount ? String(template.amount) : '',
    category: template.category || 'other_income',
    billingCycle: template.billing_cycle || 'MONTHLY',
    nextInvoiceDate: template.next_invoice_date ? parseISO(template.next_invoice_date) : new Date(),
    paymentTerms: template.payment_terms || '',
    notes: template.notes || '',
  }
}

const labelClass = 'text-xs font-medium text-muted-foreground'

function Required() {
  return <span className="text-destructive">*</span>
}

/**
 * Create or edit a recurring invoice template. Passing `recurringInvoice` edits
 * it; `preselectedClientId` locks the client when creating.
 */
export function RecurringInvoiceDialog({
  open,
  onOpenChange,
  preselectedClientId,
  recurringInvoice = null,
}) {
  const { symbol } = useWorkspaceMoney()
  const isEditMode = !!recurringInvoice
  const { data: clientData } = useClients()
  const clients = useMemo(() => clientData?.realClients || [], [clientData])

  const { mutate: createRecurring, isPending: isCreating } = useCreateRecurringInvoice()
  const { mutate: updateRecurring, isPending: isUpdating } = useUpdateRecurringInvoice()
  const isPending = isCreating || isUpdating

  const form = useForm({
    resolver: zodResolver(schema),
    mode: 'onTouched',
    defaultValues: createValues(preselectedClientId),
  })
  const { isValid } = form.formState

  // Seed once per open (and per template), so a refetch never wipes edits.
  const templateRef = useRef(recurringInvoice)
  useEffect(() => {
    templateRef.current = recurringInvoice
  })
  const seededFor = useRef(null)
  const templateId = recurringInvoice?.id
  useEffect(() => {
    if (!open) {
      seededFor.current = null
      return
    }
    const key = templateId ?? 'new'
    if (seededFor.current === key) return
    form.reset(templateRef.current ? valuesFromTemplate(templateRef.current) : createValues(preselectedClientId))
    seededFor.current = key
  }, [open, templateId, preselectedClientId, form])

  function onSubmit(v) {
    const payload = {
      client_id: v.clientId,
      amount: v.amount,
      category: v.category,
      description: v.description.trim(),
      billing_cycle: v.billingCycle,
      next_invoice_date: format(v.nextInvoiceDate, 'yyyy-MM-dd'),
      payment_terms: v.paymentTerms || null,
      notes: v.notes || null,
      is_active: v.isActive,
    }

    if (isEditMode) {
      updateRecurring(
        { id: recurringInvoice.id, updates: payload },
        {
          onSuccess: () => {
            toast.success('Recurring invoice template updated')
            onOpenChange(false)
          },
          onError: (err) => toast.error(`Failed to update template: ${err.message}`),
        },
      )
    } else {
      createRecurring(payload, {
        onSuccess: () => {
          toast.success('Recurring invoice template created')
          onOpenChange(false)
        },
        onError: (err) => toast.error(`Failed to create template: ${err.message}`),
      })
    }
  }

  const set = (name) => (value) => form.setValue(name, value, { shouldDirty: true, shouldValidate: true })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden flex flex-col bg-background max-h-[95vh]">
        <DialogHeader className="px-6 pt-5 pb-4 border-b border-border/50 shrink-0">
          <DialogTitle className="flex items-center gap-2 text-lg font-medium">
            {isEditMode ? <Pencil className="size-5 text-primary" /> : <FileText className="size-5 text-primary" />}
            {isEditMode ? 'Edit Recurring Template' : 'Create Recurring Template'}
          </DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col flex-1 min-h-0">
            <div className="flex flex-col flex-1 min-h-[400px]">
              <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6 custom-scrollbar">
                {/* Status toggle */}
                <FormField
                  control={form.control}
                  name="isActive"
                  render={({ field }) => (
                    <div className="flex items-center justify-between p-3 rounded-lg bg-muted/30 border border-border/40">
                      <div className="space-y-0.5">
                        <Label className="text-sm font-medium">Active Status</Label>
                        <p className="text-xs text-muted-foreground">
                          When active, you can quickly generate invoices.
                        </p>
                      </div>
                      <Switch aria-label="Active" checked={field.value} onCheckedChange={set('isActive')} />
                    </div>
                  )}
                />

                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="clientId"
                    render={({ field }) => (
                      <FormItem className="col-span-2">
                        <FormLabel className={labelClass}>
                          Client <Required />
                        </FormLabel>
                        <InvoiceClientSelect
                          clients={clients}
                          value={field.value}
                          onChange={set('clientId')}
                          disabled={!!preselectedClientId || isEditMode}
                        />
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                      <FormItem className="col-span-2">
                        <FormLabel className={labelClass}>
                          Line Item Description <Required />
                        </FormLabel>
                        <Input
                          placeholder="e.g. Monthly Social Media Management"
                          aria-label="Line item description"
                          className="text-sm"
                          {...field}
                        />
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="amount"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className={labelClass}>
                          Amount ({symbol}) <Required />
                        </FormLabel>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0.00"
                          aria-label="Amount"
                          className="text-sm"
                          {...field}
                        />
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="category"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className={labelClass}>
                          Category <Required />
                        </FormLabel>
                        <InvoiceCategorySelect value={field.value} onChange={set('category')} />
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="billingCycle"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className={labelClass}>
                          Billing Cycle <Required />
                        </FormLabel>
                        <Select value={field.value} onValueChange={(v) => v && set('billingCycle')(v)}>
                          <SelectTrigger aria-label="Billing cycle" className="w-full">
                            <SelectValue placeholder="Select cycle" />
                          </SelectTrigger>
                          <SelectContent>
                            {BILLING_CYCLES.map((cycle) => (
                              <SelectItem key={cycle} value={cycle}>
                                {cycle.charAt(0) + cycle.slice(1).toLowerCase()}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="nextInvoiceDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className={labelClass}>
                          Next Invoice Date <Required />
                        </FormLabel>
                        <InvoiceDateField
                          label="Next invoice date"
                          value={field.value}
                          onChange={(date) => set('nextInvoiceDate')(date ?? null)}
                        />
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="paymentTerms"
                    render={({ field }) => (
                      <FormItem className="col-span-2">
                        <FormLabel className={labelClass}>Payment Terms</FormLabel>
                        <PaymentTermsSelect
                          value={field.value}
                          onChange={set('paymentTerms')}
                          placeholder="Select terms (optional)"
                        />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="notes"
                    render={({ field }) => (
                      <FormItem className="col-span-2">
                        <FormLabel className={labelClass}>Notes</FormLabel>
                        <Textarea
                          placeholder="Additional notes for the client (optional)"
                          aria-label="Notes"
                          className="min-h-[60px] text-sm resize-none"
                          {...field}
                        />
                      </FormItem>
                    )}
                  />
                </div>
              </div>
            </div>

            <div className="shrink-0 flex justify-end gap-3 px-8 py-5 border-t border-border/50 bg-background">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
                Cancel
              </Button>
              <Button type="submit" disabled={!isValid || isPending} className="min-w-[130px]">
                {isPending ? 'Saving...' : 'Save Template'}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
