import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { usePermissions } from '@/api/usePermissions'
import { useWorkspaceMoney } from '@/api/useWorkspaceMoney'
import { useSaveWorkspaceMoney } from '@/api/agency'
import { currencyLabel, localeLabel } from '@/lib/domain/workspaceCurrency'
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

/**
 * Settings → Agency: the Workspace currency and Number format (ADR 0013,
 * #297). The Owner edits both; Admins and Members read them. Changing the
 * currency relabels every amount without converting it, so it asks first.
 */
export default function WorkspaceMoneySettings() {
  const { canEditWorkspace } = usePermissions()
  const saved = useWorkspaceMoney()
  // null until the Owner touches a picker; then the unsaved choice.
  const [draft, setDraft] = useState(null)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const save = useSaveWorkspaceMoney({
    onSuccess: () => {
      setDraft(null)
      toast.success('Currency settings saved')
    },
    onError: (err) => toast.error(err.message || 'Could not save the currency settings'),
  })

  const value = draft ?? { currency: saved.currency, locale: saved.locale }
  const currencyChanged = value.currency !== saved.currency
  const dirty = currencyChanged || value.locale !== saved.locale

  const handleSave = () => {
    if (currencyChanged) setConfirmOpen(true)
    else save.mutate(value)
  }

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-2xl font-normal tracking-tight bricolage">Currency</h2>
        <p className="text-sm text-muted-foreground font-normal">
          The currency every amount in this workspace is shown in, and how numbers are written.
        </p>
      </div>

      {canEditWorkspace ? (
        <div className="space-y-4">
          <WorkspaceMoneyFields
            idPrefix="settings-money"
            value={value}
            onChange={setDraft}
            disabled={save.isPending}
          />
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={handleSave} disabled={!dirty || save.isPending}>
              {save.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Save
            </Button>
            {dirty && (
              <Button size="sm" variant="ghost" onClick={() => setDraft(null)} disabled={save.isPending}>
                Discard
              </Button>
            )}
          </div>
        </div>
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
            <AlertDialogAction onClick={() => save.mutate(value)}>Change currency</AlertDialogAction>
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
