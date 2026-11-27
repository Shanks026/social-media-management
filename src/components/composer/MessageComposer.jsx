import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { ArrowUp, Plus, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MENTION_CLASS } from '@/lib/mentions'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '@/components/ui/input-group'
import { MentionMenu } from '@/components/composer/MentionMenu'
import { useMentionDraft } from '@/components/composer/useMentionDraft'

/**
 * The box a message is written in, with @mentions. The draft lives here, so
 * give it a `key` per thread to start afresh when the thread changes.
 *
 * `onSend({ body, mentions })` gets the trimmed text and the picked people it
 * still mentions. The draft is cleared when it resolves and kept when it throws.
 * Ctrl/Cmd + Enter sends.
 */
export function MessageComposer({
  onSend,
  candidates,
  accessIds,
  placeholder,
  label,
  sendLabel,
  errorMessage,
  menuDirection = 'up',
  className,
}) {
  const draft = useMentionDraft({ candidates, accessIds })
  // The ref blocks a second send in the same tick, before the state re-renders.
  const sendingRef = useRef(false)
  const [sending, setSending] = useState(false)

  async function send() {
    const body = draft.body.trim()
    if (!body || sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    try {
      await onSend({ body, mentions: draft.mentions() })
      draft.reset()
    } catch (err) {
      toast.error(err.message || errorMessage)
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  function handleKeyDown(e) {
    if (draft.menuKeyDown(e)) return
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault()
      send()
    }
  }

  return (
    <div className={cn('shrink-0', className)}>
      {draft.picked.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {draft.picked.map((m) => (
            <span key={m.id} className={cn(MENTION_CLASS, 'inline-flex items-center gap-1 text-xs')}>
              @{m.name}
              <button
                type="button"
                onClick={() => draft.remove(m)}
                className="hover:text-destructive"
                aria-label={`Remove mention ${m.name}`}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <InputGroup className="rounded-2xl">
        {draft.menuOpen && (
          <MentionMenu
            matches={draft.matches}
            activeIndex={draft.activeIndex}
            onHover={draft.setActiveIndex}
            onSelect={draft.select}
            direction={menuDirection}
            showAccess={!!accessIds}
          />
        )}
        <InputGroupTextarea
          ref={draft.textareaRef}
          value={draft.body}
          onChange={draft.change}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          rows={2}
          aria-label={label}
          className="min-h-14 field-sizing-fixed"
        />
        <InputGroupAddon align="block-end">
          <InputGroupButton
            variant="outline"
            size="icon-sm"
            className="rounded-full"
            onClick={draft.start}
            title="Mention a teammate"
            aria-label="Mention a teammate"
          >
            <Plus className="size-4" />
          </InputGroupButton>
          <InputGroupButton
            variant="default"
            size="icon-sm"
            className="ml-auto rounded-full"
            disabled={sending || !draft.body.trim()}
            onClick={send}
            title={`${sendLabel} (${navigator.platform?.includes('Mac') ? '⌘' : 'Ctrl'} + Enter)`}
            aria-label={sendLabel}
          >
            <ArrowUp className="size-4" />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}
