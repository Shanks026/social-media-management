import { toast } from 'sonner'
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
 * Confirm deleting a posted message. Open while `target` is set; `onDelete(target)`
 * does the delete, then the dialog toasts the outcome and calls `onClose`.
 *
 * `noun` words it per thread ("comment", "message"); `place` is where it is
 * removed from ("the thread", "the conversation").
 */
export function DeleteMessageDialog({ target, noun, place, onDelete, onClose }) {
  const Noun = noun.charAt(0).toUpperCase() + noun.slice(1)

  async function confirm() {
    if (!target) return
    try {
      await onDelete(target)
      toast.success(`${Noun} deleted`)
    } catch (err) {
      toast.error(err.message || `Failed to delete ${noun}`)
    } finally {
      onClose()
    }
  }

  return (
    <AlertDialog open={!!target} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {noun}?</AlertDialogTitle>
          <AlertDialogDescription>
            This will remove the {noun} from {place}. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={confirm}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
