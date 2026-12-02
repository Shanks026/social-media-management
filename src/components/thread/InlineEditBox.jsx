import { useState } from 'react'
import { toast } from 'sonner'
import { Check, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

/**
 * Edit a posted message in place. Saving an empty or unchanged text just
 * closes; otherwise `onSave(body)` gets the trimmed text and the box stays
 * open with a toast if it throws. The caller closes it on success.
 */
export function InlineEditBox({ initialBody, onSave, onCancel, errorMessage, rows = 2, className }) {
  const [draft, setDraft] = useState(initialBody)
  const [saving, setSaving] = useState(false)

  async function save() {
    const body = draft.trim()
    if (!body || body === initialBody) {
      onCancel()
      return
    }
    setSaving(true)
    try {
      await onSave(body)
    } catch (err) {
      toast.error(err.message || errorMessage)
      setSaving(false)
    }
  }

  return (
    <div className={cn('space-y-2', className)}>
      <Textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={rows}
        className="resize-none text-sm"
        aria-label="Edit text"
        autoFocus
      />
      <div className="flex items-center gap-2">
        <Button size="sm" className="h-7 gap-1 text-xs" disabled={saving} onClick={save}>
          <Check className="size-3" />
          {saving ? 'Saving…' : 'Save'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 gap-1 text-xs text-muted-foreground"
          onClick={onCancel}
        >
          <X className="size-3" />
          Cancel
        </Button>
      </div>
    </div>
  )
}
