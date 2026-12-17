import { useWorkspaceMoney } from '@/api/useWorkspaceMoney'
import { useEffect, useMemo, useRef } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { format, isBefore, parseISO, startOfDay } from 'date-fns'
import { toast } from 'sonner'
import { FileText, Lock, Pencil, Settings2 } from 'lucide-react'
import { useCreateInvoice, useInvoice, useNextInvoiceNumber, useUpdateInvoice } from '@/api/invoices'
import { useClients } from '@/api/clients'
import { useVocabularies } from '@/api/vocabularies'
import { useSubscription } from '@/api/useSubscription'
import { useActiveCampaignsByClient } from '@/api/campaigns'
import { editableFields } from '@/lib/domain/invoiceStatus'
import { cn } from '@/lib/utils'
import StatusBadge from '@/components/StatusBadge'
import HTMLInvoicePreview from '@/components/HTMLInvoicePreview'
import {
  InvoiceCategorySelect,
  InvoiceClientSelect,
  InvoiceDateField,
  PaymentTermsSelect,
} from '@/components/invoices/InvoiceFields'
import { LineItemsEditor } from '@/components/invoices/LineItemsEditor'
import { EMPTY_ITEM, itemsPayload, itemsTotal, toNumber } from '@/components/invoices/lineItems'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Form, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'

import { useSettingsWindow } from '@/hooks/useSettingsWindow'
// Radix Select cannot hold an empty value, so "no campaign" is this sentinel in
// the dropdown and '' in the form. It never reaches the database.
const NONE = '__none__'

const schema = z.object({
  clientId: z.string().min(1, 'Pick a client'),
  issueDate: z.date(),
  dueDate: z
    .date()
    .nullable()
    .refine((d) => !!d, 'Pick a due date'),
  category: z.string().min(1, 'Pick a category'),
  paymentTerms: z.string(),
  notes: z.string(),
  campaignId: z.string(),
  items: z
    .array(
      z.object({
        description: z.string().trim().min(1),
        quantity: z.coerce.number().positive(),
        unit_price: z.coerce.number().positive(),
      }),
    )
    .min(1),
})

const ymd = (date) => format(date, 'yyyy-MM-dd')

function createValues({ clientId, campaignId, prefill, categoryLabel = '' }) {
  // A transaction that needs an invoice opens this with its category (a Key)
  // and amount; a row without a description reads the category's Label.
  const amount = toNumber(prefill?.amount)
  const description = prefill?.description || categoryLabel || ''
  return {
    clientId: clientId || '',
    issueDate: new Date(),
    dueDate: null,
    category: prefill?.category || '',
    paymentTerms: '',
    notes: '',
    campaignId: campaignId || '',
    items: [
      amount > 0 || description
        ? { description, quantity: '1', unit_price: amount > 0 ? String(amount) : '' }
        : { ...EMPTY_ITEM },
    ],
  }
}

// Dates are calendar days: parseISO reads "2026-07-01" as local midnight, where
// new Date() would read UTC midnight and show the day before west of UTC.
// Numbers are seeded as strings, the way the inputs report them, so an
// untouched row never counts as a change.
function valuesFromInvoice(invoice) {
  return {
    clientId: invoice.client_id || '',
    issueDate: invoice.issue_date ? parseISO(invoice.issue_date) : new Date(),
    dueDate: invoice.due_date ? parseISO(invoice.due_date) : null,
    category: invoice.category || '',
    paymentTerms: invoice.payment_terms || '',
    notes: invoice.notes || '',
    campaignId: invoice.campaign_id || '',
    items:
      invoice.items?.length > 0
        ? invoice.items.map((item) => ({
            description: item.description || '',
            quantity: String(item.quantity ?? 1),
            unit_price: item.unit_price ? String(item.unit_price) : '',
          }))
        : [{ ...EMPTY_ITEM }],
  }
}

function agencyFrom(subscription) {
  return {
    agency_name: subscription?.agency_name || '',
    logo_url: subscription?.logo_url || null,
    logo_horizontal_url: subscription?.logo_horizontal_url || null,
    email: subscription?.email || '',
    mobile_number: subscription?.mobile_number || '',
    agency_address: subscription?.agency_address || null,
    agency_website: subscription?.agency_website || null,
    signatory_name: subscription?.signatory_name || null,
    signatory_designation: subscription?.signatory_designation || null,
    signature_url: subscription?.signature_url || null,
    basic_whitelabel_enabled: subscription?.basic_whitelabel_enabled ?? false,
    full_whitelabel_enabled: subscription?.full_whitelabel_enabled ?? false,
  }
}

const labelClass = 'text-xs font-medium text-muted-foreground'

function Required() {
  return <span className="text-destructive">*</span>
}

/**
 * The one dialog for creating and editing an invoice, with a live preview.
 *
 * Without `invoiceId` it creates a Draft:
 *  - preselectedClientId   locks the client picker to that client
 *  - preselectedCampaignId locks the campaign
 *  - prefill               `{ category, amount, description }` for the first row
 *  - onSuccess             called after the draft is created
 *
 * With `invoiceId` it edits that invoice. What can change follows its status
 * (`editableFields`): a Paid or Void invoice opens read-only.
 * `disableClientSelect` locks the client even on a Draft.
 */
export function InvoiceDialog({
  open,
  onOpenChange,
  invoiceId = null,
  preselectedClientId,
  preselectedCampaignId = null,
  prefill = null,
  onSuccess,
  disableClientSelect = false,
}) {
  const { formatCurrency, money } = useWorkspaceMoney()
  const isEdit = !!invoiceId
  const { open: openSettings } = useSettingsWindow()
  const { data: invoice, isLoading: invoiceLoading } = useInvoice(invoiceId)
  const { data: nextNumber } = useNextInvoiceNumber()
  const { data: clientData } = useClients()
  const { data: subscription } = useSubscription()
  const { data: vocabularies, isLoading: vocabulariesLoading } = useVocabularies()
  const { mutate: createInvoice, isPending: creating } = useCreateInvoice()
  const { mutate: updateInvoice, isPending: updating } = useUpdateInvoice()
  const isPending = creating || updating

  const clients = useMemo(() => clientData?.realClients || [], [clientData])
  const campaignsOn = !!subscription?.campaigns

  const status = isEdit ? invoice?.status : 'DRAFT'
  const editable = editableFields(status)
  // Not until the invoice has loaded: while loading, its status is unknown.
  const readOnly = isEdit && !!invoice && editable.size === 0

  const form = useForm({
    resolver: zodResolver(schema),
    mode: 'onTouched',
    defaultValues: createValues({}),
  })
  const values = useWatch({ control: form.control })
  const { isValid, isDirty } = form.formState

  // Seed once per open (and per invoice), so a background refetch never wipes
  // what is being typed.
  const seededFor = useRef(null)
  useEffect(() => {
    if (!open) {
      seededFor.current = null
      return
    }
    const key = invoiceId ?? 'new'
    if (seededFor.current === key) return
    if (isEdit) {
      if (!invoice) return
      form.reset(valuesFromInvoice(invoice))
    } else {
      // A prefilled category names the first row once its Label is known.
      const needsLabel = !!prefill?.category && !prefill?.description
      if (needsLabel && vocabulariesLoading) return
      const categoryLabel = needsLabel ? (vocabularies?.label('finance_category', prefill.category) ?? '') : ''
      form.reset(
        createValues({ clientId: preselectedClientId, campaignId: preselectedCampaignId, prefill, categoryLabel }),
      )
    }
    seededFor.current = key
  }, [open, isEdit, invoiceId, invoice, preselectedClientId, preselectedCampaignId, prefill, vocabularies, vocabulariesLoading, form])

  const clientId = values.clientId
  const { data: activeCampaigns = [] } = useActiveCampaignsByClient(clientId, { enabled: campaignsOn })
  // The linked campaign stays offered even once it is no longer active.
  const campaignOptions = useMemo(() => {
    const linked = invoice?.campaign
    const keepLinked =
      isEdit && linked && clientId === invoice.client_id && !activeCampaigns.some((c) => c.id === linked.id)
    return keepLinked ? [linked, ...activeCampaigns] : activeCampaigns
  }, [isEdit, invoice, clientId, activeCampaigns])

  const total = itemsTotal(values.items)
  const selectedClient = clients.find((c) => c.id === clientId) || null
  const invoiceNumber = isEdit ? invoice?.invoice_number || '—' : nextNumber?.formatted || 'INV-2026-001'

  const previewInvoice = {
    invoice_number: invoiceNumber,
    status: status || 'DRAFT',
    issue_date: values.issueDate ? ymd(values.issueDate) : null,
    due_date: values.dueDate ? ymd(values.dueDate) : null,
    category: values.category || null,
    payment_terms: values.paymentTerms || null,
    notes: values.notes || null,
    total,
    client: selectedClient
      ? { name: selectedClient.name, email: selectedClient.email, address: selectedClient.address }
      : invoice?.client || null,
    items: (values.items || []).map((item) => ({
      description: item.description || '',
      quantity: toNumber(item.quantity) || 1,
      unit_price: toNumber(item.unit_price),
    })),
  }
  const agency = useMemo(() => agencyFrom(subscription), [subscription])

  // A campaign belongs to one client, so switching client drops the pick.
  function changeClient(next) {
    form.setValue('clientId', next, { shouldDirty: true, shouldValidate: true })
    form.setValue('campaignId', '', { shouldDirty: true })
  }

  // Moving the issue date past the due date clears the due date.
  function changeIssueDate(date) {
    form.setValue('issueDate', date, { shouldDirty: true, shouldValidate: true })
    const due = form.getValues('dueDate')
    if (due && date && isBefore(startOfDay(due), startOfDay(date))) {
      form.setValue('dueDate', null, { shouldDirty: true, shouldValidate: true })
    }
  }

  function onSubmit(v) {
    // The campaign is written only on plans that have campaigns; otherwise the
    // stored value is left alone.
    const campaign = campaignsOn ? { campaign_id: v.campaignId || null } : {}

    if (!isEdit) {
      createInvoice(
        {
          invoice: {
            client_id: v.clientId,
            issue_date: ymd(v.issueDate),
            due_date: ymd(v.dueDate),
            category: v.category,
            payment_terms: v.paymentTerms || null,
            notes: v.notes || null,
            campaign_id: campaign.campaign_id ?? null,
          },
          items: itemsPayload(v.items),
        },
        {
          onSuccess: () => {
            toast.success('Invoice created as draft')
            onOpenChange(false)
            // Let the dialog start closing before any page transition.
            if (onSuccess) setTimeout(onSuccess, 50)
          },
          onError: (err) => toast.error(`Failed to create invoice: ${err.message}`),
        },
      )
      return
    }

    const updates = {
      due_date: ymd(v.dueDate),
      payment_terms: v.paymentTerms || null,
      notes: v.notes || null,
      category: v.category,
      ...campaign,
    }
    if (editable.has('items')) {
      updates.client_id = v.clientId
      updates.issue_date = ymd(v.issueDate)
      updates.items = itemsPayload(v.items)
    }
    updateInvoice(
      { id: invoiceId, updates },
      {
        onSuccess: () => {
          toast.success('Invoice updated')
          onOpenChange(false)
        },
        onError: (err) => toast.error(`Failed to update invoice: ${err.message}`),
      },
    )
  }

  // A Draft may be saved as it is; after sending, only a real change is saved.
  const canSave = !readOnly && isValid && !isPending && (status === 'DRAFT' || isDirty)
  const lockClient = isEdit ? !editable.has('client') || disableClientSelect : !!preselectedClientId

  let title = 'Create Invoice'
  let TitleIcon = FileText
  if (isEdit) {
    title = readOnly ? 'View Invoice' : 'Edit Invoice'
    TitleIcon = readOnly ? Lock : Pencil
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-[95vw] w-[1440px] max-h-[95vh] p-0 overflow-hidden flex flex-col bg-background"
        style={{ maxWidth: 'min(95vw, 1440px)' }}
      >
        <DialogHeader className="px-6 pt-5 pb-4 border-b border-border/50 shrink-0">
          <DialogTitle className="flex items-center gap-2 text-lg font-medium">
            <TitleIcon className={cn('size-5', readOnly ? 'text-muted-foreground' : 'text-primary')} />
            {title}
            {isEdit && status && <StatusBadge entity="invoice" status={status} className="ml-2" />}
          </DialogTitle>
        </DialogHeader>

        {isEdit && invoiceLoading ? (
          <div className="flex items-center justify-center py-24 text-muted-foreground text-sm">
            Loading invoice…
          </div>
        ) : (
          <div className="flex flex-col lg:flex-row flex-1 min-h-0">
            {/* Left: live preview */}
            <div className="lg:w-[55%] min-h-[400px] lg:min-h-0 bg-[#f3f4f6] dark:bg-zinc-950/50 border-b lg:border-b-0 lg:border-r border-border/50 flex flex-col min-w-0">
              <div className="px-4 py-2.5 border-b border-border/50 bg-background/50 shrink-0">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Live Preview
                </p>
              </div>
              <div className="flex-1 overflow-y-auto p-4 md:p-8 flex justify-center custom-scrollbar">
                <div className="w-full max-w-[700px] shrink-0">
                  <HTMLInvoicePreview invoice={previewInvoice} agency={agency} money={money} />
                </div>
              </div>
            </div>

            {/* Right: form */}
            <Form {...form}>
              <form
                onSubmit={form.handleSubmit(onSubmit)}
                className="lg:w-[45%] shrink-0 flex flex-col min-h-0"
              >
                <div className="flex-1 overflow-y-auto px-8 py-6 space-y-6 custom-scrollbar">
                  <div className="flex items-center justify-between p-3 rounded-lg bg-muted/30 border border-border/40">
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-muted-foreground font-medium">Invoice #</span>
                      <span className="text-sm font-mono font-semibold text-foreground">{invoiceNumber}</span>
                    </div>
                    {isEdit && status && <StatusBadge entity="invoice" status={status} />}
                  </div>

                  {(status === 'SENT' || status === 'OVERDUE') && (
                    <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/40 text-amber-700 dark:text-amber-400 text-xs">
                      <Lock className="size-3.5 shrink-0" />
                      Client and line items are locked after sending. You can still update the due date,
                      payment terms, category, campaign and notes.
                    </div>
                  )}

                  <FormField
                    control={form.control}
                    name="clientId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className={labelClass}>
                          Client <Required />
                        </FormLabel>
                        <InvoiceClientSelect
                          clients={clients}
                          value={field.value}
                          onChange={changeClient}
                          disabled={lockClient}
                        />
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="grid grid-cols-2 gap-3">
                    <FormField
                      control={form.control}
                      name="issueDate"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className={labelClass}>Issue Date</FormLabel>
                          <InvoiceDateField
                            label="Issue date"
                            value={field.value}
                            onChange={changeIssueDate}
                            disabled={!editable.has('issueDate')}
                          />
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="dueDate"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className={labelClass}>
                            Due Date <Required />
                          </FormLabel>
                          <InvoiceDateField
                            label="Due date"
                            value={field.value}
                            onChange={(date) => form.setValue('dueDate', date ?? null, { shouldDirty: true, shouldValidate: true })}
                            disabled={!editable.has('dueDate')}
                            isDisabledDate={(date) =>
                              !!values.issueDate && isBefore(startOfDay(date), startOfDay(values.issueDate))
                            }
                          />
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <FormField
                      control={form.control}
                      name="category"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className={labelClass}>
                            Category <Required />
                          </FormLabel>
                          <InvoiceCategorySelect
                            value={field.value}
                            onChange={(v) => form.setValue('category', v, { shouldDirty: true, shouldValidate: true })}
                            disabled={!editable.has('category')}
                          />
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="paymentTerms"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className={labelClass}>Payment Terms</FormLabel>
                          <PaymentTermsSelect
                            value={field.value}
                            onChange={(v) => form.setValue('paymentTerms', v, { shouldDirty: true })}
                            disabled={!editable.has('paymentTerms')}
                          />
                        </FormItem>
                      )}
                    />
                  </div>

                  {campaignsOn && campaignOptions.length > 0 && (
                    <FormField
                      control={form.control}
                      name="campaignId"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className={labelClass}>Campaign</FormLabel>
                          <Select
                            value={field.value || NONE}
                            onValueChange={(v) => v && form.setValue('campaignId', v === NONE ? '' : v, { shouldDirty: true })}
                            disabled={!editable.has('campaign') || (!isEdit && !!preselectedCampaignId)}
                          >
                            <SelectTrigger aria-label="Campaign" className="w-full">
                              <SelectValue placeholder="No campaign (optional)" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={NONE}>No campaign</SelectItem>
                              {campaignOptions.map((c) => (
                                <SelectItem key={c.id} value={c.id}>
                                  {c.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </FormItem>
                      )}
                    />
                  )}

                  <Separator />

                  <LineItemsEditor
                    control={form.control}
                    register={form.register}
                    disabled={!editable.has('items')}
                  />

                  <Separator />

                  <div className="flex justify-end">
                    <div className="flex items-center justify-between w-52 text-sm font-semibold">
                      <span>Total</span>
                      <span className="tabular-nums">{formatCurrency(total, { decimals: 2 })}</span>
                    </div>
                  </div>

                  <FormField
                    control={form.control}
                    name="notes"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className={labelClass}>Notes</FormLabel>
                        <Textarea
                          placeholder="Additional notes for the client (optional)"
                          aria-label="Notes"
                          disabled={!editable.has('notes')}
                          className={cn('min-h-[60px] text-sm resize-none', !editable.has('notes') && 'opacity-60')}
                          {...field}
                        />
                      </FormItem>
                    )}
                  />
                </div>

                {/* Actions, sticky at the bottom */}
                <div
                  className={cn(
                    'shrink-0 flex items-center gap-3 px-8 py-5 border-t border-border/50 bg-background',
                    isEdit ? 'justify-end' : 'justify-between',
                  )}
                >
                  {!isEdit && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        onOpenChange(false)
                        openSettings('invoicing')
                      }}
                      className="gap-1.5 text-muted-foreground"
                    >
                      <Settings2 className="size-4" />
                      Invoice settings
                    </Button>
                  )}
                  <div className="flex items-center gap-3">
                    <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
                      {readOnly ? 'Close' : 'Cancel'}
                    </Button>
                    {!readOnly && (
                      <Button type="submit" disabled={!canSave} className="min-w-[130px]">
                        {isEdit
                          ? isPending ? 'Saving...' : 'Save Changes'
                          : isPending ? 'Creating...' : 'Save as Draft'}
                      </Button>
                    )}
                  </div>
                </div>
              </form>
            </Form>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

export default InvoiceDialog
