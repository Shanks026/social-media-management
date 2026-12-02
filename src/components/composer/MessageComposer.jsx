import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ArrowUp, AtSign, ListChecks, PencilRuler, Plus, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { IMPORTANT_MENTION_CLASS, MENTION_CLASS } from '@/lib/mentions'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '@/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { AttachEntityMenu } from '@/components/chat/AttachEntityMenu'
import { MentionMenu } from '@/components/composer/MentionMenu'
import { useMentionDraft } from '@/components/composer/useMentionDraft'
import { useReferenceDraft } from '@/components/composer/useReferenceDraft'

const sendShortcut = () => `${navigator.platform?.includes('Mac') ? '⌘' : 'Ctrl'} + Enter`

/**
 * The box a message is written in, with @mentions. The draft lives here, so
 * give it a `key` per thread to start afresh when the thread changes.
 *
 * `onSend({ body, mentions, references })` gets the trimmed text, the picked
 * people it still mentions and, with `attachments`, the attached Deliverables
 * and Tasks it still names. The draft is cleared when it resolves and kept when
 * it throws. Ctrl/Cmd + Enter sends; a second send while one is in flight does
 * nothing.
 *
 * Candidates are `{ id, name, avatar_url }`; one with `special` ('everyone' or
 * 'important') and an `icon` shows that icon instead of an avatar.
 *
 * `attachments` turns the "+" button into a menu (mention, attach Deliverable,
 * attach Task) and makes "/" open the attach menu.
 */
export function MessageComposer({
  onSend,
  candidates,
  accessIds,
  attachments = false,
  placeholder,
  label,
  sendLabel,
  sendTooltip = sendLabel,
  errorMessage,
  menuDirection = 'up',
  rows = 2,
  autoFocus = false,
  textareaClassName = 'min-h-14 field-sizing-fixed',
  sendClassName,
  className,
}) {
  const draft = useMentionDraft({ candidates, accessIds })
  const refs = useReferenceDraft(draft)
  const [plusOpen, setPlusOpen] = useState(false)
  const attachMenuRef = useRef(null)
  // The ref blocks a second send in the same tick, before the state re-renders.
  const sendingRef = useRef(false)
  const [sending, setSending] = useState(false)

  // The attach menu is a positioned div, not a Radix Popover, so it needs its
  // own click-outside dismissal. Escape is handled on the menu itself.
  const attachOpen = !!refs.menu
  const closeAttach = refs.close
  useEffect(() => {
    if (!attachOpen) return
    function handlePointerDown(e) {
      if (attachMenuRef.current && !attachMenuRef.current.contains(e.target)) closeAttach()
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [attachOpen, closeAttach])

  async function send() {
    const body = draft.body.trim()
    if (!body || sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    try {
      await onSend({ body, mentions: draft.mentions(), references: refs.inText(body) })
      draft.reset()
      refs.reset()
    } catch (err) {
      toast.error(err.message || errorMessage)
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  function handleChange(e) {
    if (attachments && refs.slashChange(e)) return
    draft.change(e)
  }

  function handleKeyDown(e) {
    if (draft.menuKeyDown(e)) return
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault()
      send()
    }
  }

  const plusButtonProps = {
    variant: 'outline',
    size: 'icon-sm',
    className: 'rounded-full',
  }

  return (
    <div className={cn('shrink-0', className)}>
      {draft.picked.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {draft.picked.map((m) => (
            <span
              key={m.id}
              className={cn(
                m.special === 'important' ? IMPORTANT_MENTION_CLASS : MENTION_CLASS,
                'inline-flex items-center gap-1 text-xs',
              )}
            >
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
      {refs.pending.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {refs.pending.map((r, i) => (
            <span
              key={`${r.type}-${r.id}-${i}`}
              className="inline-flex items-center gap-1 rounded border border-blue-200 px-1.5 py-0.5 text-xs font-medium text-blue-600 dark:border-blue-900 dark:text-blue-400"
            >
              {r.title}
              <button
                type="button"
                onClick={() => refs.remove(r)}
                className="hover:text-destructive"
                aria-label={`Remove ${r.title}`}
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
        {refs.menu && (
          <div
            ref={attachMenuRef}
            className={cn(
              'absolute left-0 z-50',
              menuDirection === 'down' ? 'top-full mt-2' : 'bottom-full mb-2',
            )}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                refs.close()
              }
            }}
          >
            <AttachEntityMenu initialCategory={refs.menu.category} onSelect={refs.select} />
          </div>
        )}
        <InputGroupTextarea
          ref={draft.textareaRef}
          value={draft.body}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          rows={rows}
          autoFocus={autoFocus}
          aria-label={label}
          className={textareaClassName}
        />
        <InputGroupAddon align="block-end">
          {attachments ? (
            <Popover open={plusOpen} onOpenChange={setPlusOpen}>
              <PopoverTrigger asChild>
                <InputGroupButton
                  {...plusButtonProps}
                  title="Mention or attach"
                  aria-label="Mention or attach"
                >
                  <Plus className="size-4" />
                </InputGroupButton>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-52 p-1.5">
                <PlusMenuItem icon={AtSign} onClick={() => { setPlusOpen(false); draft.start() }}>
                  Mention teammate
                </PlusMenuItem>
                <PlusMenuItem icon={PencilRuler} onClick={() => { setPlusOpen(false); refs.open('post') }}>
                  Attach deliverable
                </PlusMenuItem>
                <PlusMenuItem icon={ListChecks} onClick={() => { setPlusOpen(false); refs.open('task') }}>
                  Attach task
                </PlusMenuItem>
              </PopoverContent>
            </Popover>
          ) : (
            <InputGroupButton
              {...plusButtonProps}
              onClick={draft.start}
              title="Mention a teammate"
              aria-label="Mention a teammate"
            >
              <Plus className="size-4" />
            </InputGroupButton>
          )}
          <InputGroupButton
            variant="default"
            size="icon-sm"
            className={cn('ml-auto rounded-full', sendClassName)}
            disabled={sending || !draft.body.trim()}
            onClick={send}
            title={`${sendTooltip} (${sendShortcut()})`}
            aria-label={sendLabel}
          >
            <ArrowUp className="size-4" />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}

function PlusMenuItem({ icon: Icon, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-left transition-colors hover:bg-muted/60"
    >
      <Icon className="size-4 text-muted-foreground" /> {children}
    </button>
  )
}
