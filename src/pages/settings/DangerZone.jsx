import { formatDate } from '@/lib/format'
import { useState } from 'react'
import { toast } from 'sonner'
import { CalendarClock, Loader2, Trash2 } from 'lucide-react'

import { useAuth } from '@/context/AuthContext'
import { useSubscription } from '@/api/useSubscription'
import { useRequestWorkspaceDeletion, useCancelWorkspaceDeletion } from '@/api/team'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SettingsCard, SettingsRow } from '@/components/settings/SettingsSection'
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

/** Settings window → Danger zone: schedule or cancel workspace deletion. */
export default function DangerZone() {
  const { user, workspaceUserId } = useAuth()
  const { data: sub } = useSubscription()

  const isOwner = !!user?.id && user.id === workspaceUserId
  const agencyName = sub?.agency_name || 'Tercero'
  const isPending = sub?.is_pending_deletion
  const scheduledAt = sub?.deletion_scheduled_at

  const [open, setOpen] = useState(false)
  const [confirmText, setConfirmText] = useState('')

  const schedule = useRequestWorkspaceDeletion({
    onSuccess: () => {
      setOpen(false)
      toast.success('Workspace scheduled for deletion. You can cancel any time before then.')
    },
    onError: (err) => toast.error(err.message || 'Failed to schedule deletion'),
  })

  const cancel = useCancelWorkspaceDeletion({
    onSuccess: () => {
      toast.success('Deletion cancelled. Your workspace is safe.')
    },
    onError: (err) => toast.error(err.message || 'Failed to cancel deletion'),
  })

  if (!isOwner) {
    return (
      <p className="text-[13px] text-muted-foreground">
        Only the workspace owner can delete the workspace.
      </p>
    )
  }

  // ── Pending deletion: show the scheduled state + cancel ──
  if (isPending) {
    return (
      <SettingsCard className="border-destructive/40">
        <SettingsRow
          icon={CalendarClock}
          label={`Deletion scheduled for ${formatDate(scheduledAt)}`}
          description="Everything in this workspace is erased on that date. Until then you keep full access, so export what you need or call it off."
          className="[&_svg]:text-destructive"
        >
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-[13px]"
            onClick={() => cancel.mutate()}
            disabled={cancel.isPending}
          >
            {cancel.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Cancel deletion
          </Button>
        </SettingsRow>
      </SettingsCard>
    )
  }

  // ── Default: offer to schedule deletion ──
  const canConfirm = confirmText.trim() === agencyName

  return (
    <>
      <SettingsCard className="border-destructive/40">
        <SettingsRow
          icon={Trash2}
          label="Delete this workspace"
          description="Schedules permanent deletion of every client, deliverable, campaign, finance record, document, proposal and uploaded file. Team members lose access and your account is closed. You have 14 days to cancel; after that nothing can be recovered."
          className="items-start [&_svg]:text-destructive"
        >
          <Button
            variant="destructive"
            size="sm"
            className="h-8 text-[13px]"
            onClick={() => {
              setConfirmText('')
              setOpen(true)
            }}
          >
            Schedule deletion
          </Button>
        </SettingsRow>
      </SettingsCard>

      <AlertDialog open={open} onOpenChange={(v) => !schedule.isPending && setOpen(v)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Schedule deletion of “{agencyName}”?</AlertDialogTitle>
            <AlertDialogDescription>
              The workspace will be permanently erased in 14 days unless you cancel.
              Type <strong className="text-foreground">{agencyName}</strong> to confirm.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-2">
            <Label htmlFor="confirm-delete" className="sr-only">
              Workspace name
            </Label>
            <Input
              id="confirm-delete"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={agencyName}
              autoComplete="off"
              disabled={schedule.isPending}
            />
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={schedule.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={!canConfirm || schedule.isPending}
              onClick={(e) => {
                e.preventDefault()
                schedule.mutate()
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {schedule.isPending ? (
                <>
                  <Loader2 className="size-4 mr-2 animate-spin" />
                  Scheduling…
                </>
              ) : (
                'Schedule deletion'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
