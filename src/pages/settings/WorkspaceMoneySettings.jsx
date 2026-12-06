import { useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { usePermissions } from '@/api/usePermissions'
import { useWorkspaceMoney } from '@/api/useWorkspaceMoney'
import { useSaveWorkspaceMoney } from '@/api/agency'
import { CURRENCIES, LOCALES, currencyLabel, localeLabel } from '@/lib/domain/workspaceCurrency'
import WorkspaceMoneyFields from '@/components/WorkspaceMoneyFields'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

const schema = z.object({
  currency: z.enum(CURRENCIES),
  locale: z.enum(LOCALES),
})

/**
 * Settings → Agency: the Workspace currency and Number format (ADR 0013,
 * #297). Only the Owner edits them, as the database does (anyone else gets
 * `not_allowed`); Admins, Members and superadmins read them. Changing the
 * currency relabels every amount without converting it, so it asks first.
 */
export default function WorkspaceMoneySettings() {
  const { isOwner } = usePermissions()
  const saved = useWorkspaceMoney()
  const [confirmOpen, setConfirmOpen] = useState(false)

  // The saved values are the form's baseline; it follows them when they change.
  const savedValues = useMemo(
    () => ({ currency: saved.currency, locale: saved.locale }),
    [saved.currency, saved.locale],
  )
  const form = useForm({ resolver: zodResolver(schema), values: savedValues })
  const value = useWatch({ control: form.control })

  const save = useSaveWorkspaceMoney({
    onSuccess: (_data, submitted) => {
      form.reset(submitted)
      toast.success('Currency settings saved')
    },
    onError: (err) => toast.error(err.message || 'Could not save the currency settings'),
  })

  const currencyChanged = value.currency !== saved.currency
  const dirty = currencyChanged || value.locale !== saved.locale

  // A currency change relabels every amount, so it asks first.
  const handleSave = form.handleSubmit((values) => {
    if (values.currency !== saved.currency) setConfirmOpen(true)
    else save.mutate(values)
  })

  const handlePick = (next) => {
    form.setValue('currency', next.currency, { shouldDirty: true, shouldValidate: true })
    form.setValue('locale', next.locale, { shouldDirty: true, shouldValidate: true })
  }

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-2xl font-normal tracking-tight bricolage">Currency</h2>
        <p className="text-sm text-muted-foreground font-normal">
          The currency every amount in this workspace is shown in, and how numbers are written.
        </p>
      </div>

      {isOwner ? (
        <form className="space-y-4" onSubmit={handleSave} noValidate>
          <WorkspaceMoneyFields
            idPrefix="settings-money"
            value={value}
            onChange={handlePick}
            disabled={save.isPending}
          />
          {(form.formState.errors.currency || form.formState.errors.locale) && (
            <p className="text-sm text-destructive">Pick a supported currency and number format.</p>
          )}
          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" disabled={!dirty || save.isPending}>
              {save.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Save
            </Button>
            {dirty && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => form.reset(savedValues)}
                disabled={save.isPending}
              >
                Discard
              </Button>
            )}
          </div>
        </form>
      ) : (
        <dl className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <ReadOnlyValue label="Currency" value={currencyLabel(saved.currency)} />
          <ReadOnlyValue label="Number format" value={localeLabel(saved.locale)} />
        </dl>
      )}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Change the currency to {currencyLabel(value.currency)}?</AlertDialogTitle>
            <AlertDialogDescription>
              Every amount in this workspace, including existing invoices, proposals and expenses,
              will show in the new currency. Amounts are relabelled, not converted: 1,000{' '}
              {saved.currency} becomes 1,000 {value.currency}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => save.mutate(form.getValues())}>
              Change currency
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

function ReadOnlyValue({ label, value }) {
  return (
    <div className="space-y-1">
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className="text-sm text-foreground">{value}</dd>
    </div>
  )
}
