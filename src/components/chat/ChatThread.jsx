import { formatDate } from '@/lib/format'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { ListChecks, Lock, Pencil, SmilePlus, Trash2, TriangleAlert, Users, X, Check, PencilRuler } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/context/AuthContext'
import { useMemberMap } from '@/api/team'
import { usePermissions } from '@/api/usePermissions'
import { useTasks } from '@/api/tasks'
import {
  useChannelMessages,
  useSendMessage,
  useDeleteMessage,
  useRefreshChannel,
  editMessage,
  toggleChatReaction,
  markChannelRead,
  CHAT_REACTION_EMOJIS,
} from '@/api/chat'
import {
  splitMentions,
  MENTION_TEXT_CLASS,
  MY_MENTION_TEXT_CLASS,
  IMPORTANT_TEXT_CLASS,
} from '@/lib/mentions'
import { SYSTEM_ROLE_PALETTE } from '@/lib/team-roles'
import { splitReferences } from '@/lib/references'
import { MemberAvatar } from '@/components/MemberAvatar'
import { ChatEntityCard } from '@/components/chat/ChatEntityCard'
import { Message, MessageAvatar as MessageAvatarSlot, MessageContent, MessageHeader } from '@/components/ui/message'
import { Bubble, BubbleContent, BubbleReactions } from '@/components/ui/bubble'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { MessageComposer } from '@/components/composer/MessageComposer'
import { Skeleton } from '@/components/ui/skeleton'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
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

// Mentions inside your own (colored, bg-chat-self) bubble need a lighter
// treatment — MENTION_TEXT_CLASS/MY_MENTION_TEXT_CLASS assume a neutral
// background (comments, and other people's messages here).
const OWN_MENTION_CLASS = 'font-semibold'

// Pseudo-mentions — not real workspace members, so they're prepended to the
// candidate list rather than sourced from memberMap. Both broadcast to the
// whole workspace (see handleSend); "Important" always renders in red
// regardless of who sent it, "Everyone" renders exactly like a normal
// @Name mention (Decision: keep it visually unremarkable, only the
// notification fan-out behavior is special).
const SPECIAL_MENTIONS = [
  { id: '__everyone__', name: 'Everyone', special: 'everyone', icon: Users },
  { id: '__important__', name: 'Important', special: 'important', icon: TriangleAlert },
]

function referenceHref(reference) {
  if (reference.type === 'post') return `/clients/${reference.client_id}/deliverables/${reference.id}`
  return `/tasks/${reference.id}`
}

// Renders a message body that may contain both [[Title]] entity references
// and @Name mentions. References are matched first (an unambiguous bracketed
// delimiter), then each remaining plain-text span is checked for mentions —
// a message can contain both kinds of token at once.
function MessageBody({ body, mentionNames, myMentionName, references, isOwn, visibleTaskIds }) {
  const refSegments = splitReferences(body, references)
  return (
    <>
      {refSegments.map((seg, i) => {
        if (seg.isReference) {
          // Tasks are RLS-scoped to creator/assignee/admin (unlike
          // deliverables, which are workspace-wide) — the title snapshot
          // stored on the message is otherwise shown to every viewer
          // regardless of access, which defeats the point of ChatTaskCard's
          // "you don't have access" fallback below. Redact the title (and
          // drop the link, since it would only land on a no-op page anyway)
          // for a task reference absent from this viewer's own visible list.
          const isRestrictedTask = seg.reference.type === 'task' && visibleTaskIds && !visibleTaskIds.has(seg.reference.id)
          if (isRestrictedTask) {
            return (
              <span key={i} className="inline-flex items-center gap-1 align-text-bottom text-muted-foreground italic">
                <Lock className="size-3.5 shrink-0" />
                a restricted task
              </span>
            )
          }
          const ReferenceIcon = seg.reference.type === 'task' ? ListChecks : PencilRuler
          return (
            <Link
              key={i}
              to={referenceHref(seg.reference)}
              className={cn(
                'inline-flex items-center gap-1 align-text-bottom underline underline-offset-2',
                isOwn
                  ? 'font-semibold'
                  : 'font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300',
              )}
            >
              <ReferenceIcon className="size-3.5 shrink-0" />
              {seg.text}
            </Link>
          )
        }
        return splitMentions(seg.text, mentionNames).map((mseg, j) => {
          if (!mseg.isMention) return <span key={`${i}-${j}`}>{mseg.text}</span>
          // "@Important" on your own (blue) bubble reuses OWN_MENTION_CLASS
          // like every other token there — a solid red pill was tried but
          // read as a clashing error badge rather than urgent text. Red only
          // shows up on other people's (neutral-bubble) messages.
          if (mseg.text === '@Important' && !isOwn) {
            return (
              <span key={`${i}-${j}`} className={IMPORTANT_TEXT_CLASS}>
                {mseg.text}
              </span>
            )
          }
          if (isOwn) {
            return (
              <span key={`${i}-${j}`} className={OWN_MENTION_CLASS}>
                {mseg.text}
              </span>
            )
          }
          return (
            <span key={`${i}-${j}`} className={myMentionName && mseg.text === myMentionName ? MY_MENTION_TEXT_CLASS : MENTION_TEXT_CLASS}>
              {mseg.text}
            </span>
          )
        })
      })}
    </>
  )
}

// ─── Reactions — near-literal copy of CommentThread's, pointed at chat's
// own toggle RPC/emoji set (independent DB constraint from comments). ─────────

function groupReactions(reactions, memberMap, currentUserId) {
  const map = new Map()
  for (const r of reactions) {
    if (!map.has(r.emoji)) map.set(r.emoji, [])
    map.get(r.emoji).push(r.user_id)
  }
  return Array.from(map.entries()).map(([emoji, userIds]) => ({
    emoji,
    count: userIds.length,
    reactedByMe: userIds.includes(currentUserId),
    reactorNames: userIds
      .map((uid) => memberMap[uid]?.full_name || memberMap[uid]?.email || 'Someone')
      .join(', '),
  }))
}

// Lives in the hover action-icon row (with edit/delete) — just opens the
// emoji grid. Not gated by canModify: any channel member can react.
function ReactionTriggerButton({ messageId, onReacted }) {
  const [pickerOpen, setPickerOpen] = useState(false)

  async function handlePick(emoji) {
    setPickerOpen(false)
    try {
      await toggleChatReaction(messageId, emoji)
      onReacted()
    } catch (err) {
      toast.error(err.message || 'Failed to react')
    }
  }

  return (
    <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
      <PopoverTrigger asChild>
        <button
          className="text-muted-foreground hover:text-foreground p-0.5"
          title="Add reaction"
          aria-label="Add reaction"
        >
          <SmilePlus className="size-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto p-1.5">
        <div className="grid grid-cols-6 gap-0.5">
          {CHAT_REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              onClick={() => handlePick(emoji)}
              className="flex items-center justify-center size-8 rounded-md text-lg hover:bg-muted transition-colors"
            >
              {emoji}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

// Renders nothing when a message has zero reactions. Otherwise sits inside
// <BubbleReactions>, which positions this whole cluster overlapping the
// bubble's bottom edge (shadcn's intended chat-bubble reaction treatment).
function BubbleReactionsRow({ messageId, reactions, memberMap, currentUserId, onReacted, isOwn }) {
  const grouped = useMemo(
    () => groupReactions(reactions || [], memberMap, currentUserId),
    [reactions, memberMap, currentUserId],
  )

  if (grouped.length === 0) return null

  async function handleToggle(emoji) {
    try {
      await toggleChatReaction(messageId, emoji)
      onReacted()
    } catch (err) {
      toast.error(err.message || 'Failed to react')
    }
  }

  return (
    <BubbleReactions align={isOwn ? 'end' : 'start'}>
      {grouped.map((r) => (
        <Tooltip key={r.emoji}>
          <TooltipTrigger asChild>
            <button
              onClick={() => handleToggle(r.emoji)}
              className={cn(
                'flex items-center gap-0.5 rounded-full px-1 transition-colors',
                r.reactedByMe ? 'ring-2 ring-indigo-400' : 'hover:bg-background/60',
              )}
            >
              <span>{r.emoji}</span>
              {r.count > 1 && <span className="text-xs tabular-nums">{r.count}</span>}
            </button>
          </TooltipTrigger>
          <TooltipContent>{r.reactorNames}</TooltipContent>
        </Tooltip>
      ))}
    </BubbleReactions>
  )
}

function ChatMessageRow({ message, author, isOwn, canModify, canDelete, showRoleColor, mentionNames, myMentionName, memberMap, currentUserId, highlighted, onReacted, onDeleted, visibleTaskIds }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(message.body)
  const [saving, setSaving] = useState(false)
  const isDeleted = !!message.deleted_at
  // A hard-deleted member is gone from memberMap, and their message rows have
  // had author_user_id nulled — so the name comes off the snapshot stored on
  // the message itself. Without this the log would read "Unknown" (or, before
  // the rows stopped being reassigned, the owner's name, which was worse: it
  // put words in someone's mouth).
  const departed = !author && !!message.author_name
  const name = author?.full_name || author?.email || message.author_name || 'Unknown'

  async function handleSaveEdit() {
    const trimmed = draft.trim()
    if (!trimmed || trimmed === message.body) {
      setEditing(false)
      setDraft(message.body)
      return
    }
    setSaving(true)
    try {
      await editMessage(message.id, trimmed)
      setEditing(false)
    } catch (err) {
      toast.error(err.message || 'Failed to update message')
    } finally {
      setSaving(false)
    }
  }

  if (isDeleted) {
    return (
      <Message id={`chat-message-${message.id}`} align={isOwn ? 'end' : 'start'}>
        <MessageContent>
          <p className="w-fit max-w-full rounded-2xl bg-muted/60 px-3 py-2 text-sm italic text-muted-foreground">
            This message was deleted.
          </p>
        </MessageContent>
      </Message>
    )
  }

  return (
    <Message
      id={`chat-message-${message.id}`}
      align={isOwn ? 'end' : 'start'}
      className={cn('group/row -mx-2 rounded-lg px-2 transition-colors duration-1000', highlighted && 'bg-indigo-50 dark:bg-indigo-950/40')}
    >
      {!isOwn && (
        <MessageAvatarSlot className="size-7 min-w-7 bg-transparent">
          {/* Falls back to the snapshot so a departed author still gets their
              own initial rather than a "?" placeholder. */}
          <MemberAvatar member={author ?? (departed ? { full_name: message.author_name } : null)} />
        </MessageAvatarSlot>
      )}
      <MessageContent className={message.references?.length === 1 ? 'max-w-full' : 'max-w-[70%]'}>
        <MessageHeader className={cn(isOwn && 'flex-row-reverse')}>
          {/* Role tint only in the shared workspace room. A DM has exactly two
              people in it and you already know who the other one is, so the
              color carries no information there. */}
          {!isOwn && (
            <span className={cn('font-medium text-foreground', showRoleColor && SYSTEM_ROLE_PALETTE[author?.system_role]?.name)}>
              {name}
            </span>
          )}
          {/* They no longer have an account, so the name is all that is left —
              say so rather than letting it read as a current teammate. */}
          {departed && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="rounded bg-muted px-1 py-px text-[10px] font-medium text-muted-foreground">
                  no longer available
                </span>
              </TooltipTrigger>
              <TooltipContent>
                This person has been removed from the workspace. Their messages are kept for reference.
              </TooltipContent>
            </Tooltip>
          )}
          {message.body?.includes('@Important') && (
            <TriangleAlert className="size-3 shrink-0 text-red-500" aria-label="Important message" />
          )}
          {message.body?.includes('@Everyone') && (
            <Users className="size-3 shrink-0 text-indigo-500" aria-label="Everyone mentioned" />
          )}
          <span className="whitespace-nowrap">
            {formatDate(message.created_at, 'relative')}
            {message.updated_at && ' · edited'}
          </span>
          {!editing && (
            <span className="flex items-center gap-1 opacity-0 transition-opacity group-hover/row:opacity-100">
              <ReactionTriggerButton messageId={message.id} onReacted={onReacted} />
              {canModify && (
                <button
                  onClick={() => { setDraft(message.body); setEditing(true) }}
                  className="text-muted-foreground hover:text-foreground p-0.5"
                  title="Edit"
                  aria-label="Edit message"
                >
                  <Pencil className="size-3" />
                </button>
              )}
              {canDelete && (
                <button
                  onClick={() => onDeleted(message)}
                  className="text-muted-foreground hover:text-destructive p-0.5"
                  title="Delete"
                  aria-label="Delete message"
                >
                  <Trash2 className="size-3" />
                </button>
              )}
            </span>
          )}
        </MessageHeader>

        {editing ? (
          <div className="w-full space-y-2">
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={2}
              className="resize-none text-sm"
              autoFocus
            />
            <div className="flex items-center gap-2">
              <Button size="sm" className="h-7 gap-1 text-xs" disabled={saving} onClick={handleSaveEdit}>
                <Check className="size-3" />
                {saving ? 'Saving…' : 'Save'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 gap-1 text-xs text-muted-foreground"
                onClick={() => { setEditing(false); setDraft(message.body) }}
              >
                <X className="size-3" />
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <>
            <Bubble align={isOwn ? 'end' : 'start'} variant={isOwn ? 'self' : 'muted'}>
              <BubbleContent className="rounded-2xl text-sm whitespace-pre-wrap wrap-break-word">
                <MessageBody
                  body={message.body}
                  mentionNames={mentionNames}
                  myMentionName={myMentionName}
                  references={message.references}
                  isOwn={isOwn}
                  visibleTaskIds={visibleTaskIds}
                />
              </BubbleContent>
              <BubbleReactionsRow
                messageId={message.id}
                reactions={message.reactions}
                memberMap={memberMap}
                currentUserId={currentUserId}
                onReacted={onReacted}
                isOwn={isOwn}
              />
            </Bubble>
            {/* Rich preview only for exactly one reference — more than one
                falls back to the inline links above (Phase 7, Decision 5). */}
            {message.references?.length === 1 && (
              <ChatEntityCard reference={message.references[0]} />
            )}
          </>
        )}
      </MessageContent>
    </Message>
  )
}

// Renders the message list + composer for one channel. Used for both the
// workspace channel and DMs — the caller just passes a different channelId.
// channelType gates admin-delete-override: admins can moderate the shared
// workspace room, but never reach into a private DM they aren't part of
// (enforced server-side in soft_delete_chat_message; canDelete here just
// keeps the UI consistent with what the RPC will actually allow).
export function ChatThread({ channelId, channelType, otherUserId }) {
  const { user } = useAuth()
  const { isAdmin } = usePermissions()
  const { mutateAsync: sendMessageAndRefresh } = useSendMessage()
  const { mutateAsync: deleteMessageAndRefresh } = useDeleteMessage()
  const invalidate = useRefreshChannel(channelId)
  const { data: messages = [], isLoading } = useChannelMessages(channelId)
  const memberMap = useMemberMap()
  const [searchParams, setSearchParams] = useSearchParams()

  // Task references are RLS-scoped to creator/assignee/admin (unlike
  // deliverables) — this viewer's own visible task ids, so MessageBody can
  // redact a referenced task's title/link when this viewer isn't one of
  // them, instead of leaking the title snapshot to everyone regardless of
  // access (see ChatEntityCard.jsx's matching "you don't have access" card).
  const { data: myTasks = [] } = useTasks()
  const visibleTaskIds = useMemo(() => new Set(myTasks.map((t) => t.id)), [myTasks])

  const [deleting, setDeleting] = useState(null)
  const bottomRef = useRef(null)
  const scrollContentRef = useRef(null)

  // Stick-to-bottom on new messages / channel switch. Deliberately a plain
  // effect rather than adopting @shadcn/message-scroller (a new npm
  // dependency, not copy-paste source like normal shadcn components) — chat
  // threads here are small with no pagination yet, so scroll-to-bottom-on-
  // change is the simplest correct behavior. Revisit if threads grow long.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' })
  }, [channelId, messages.length])

  // The scroll above lands short of the true bottom on initial load: avatars,
  // media thumbnails, and ChatEntityCard's own async post/task fetch all
  // resolve after that first scrollIntoView, growing the content height
  // afterward. Re-correct for a short settling window after mount/channel
  // switch via ResizeObserver, then stop so it doesn't yank the view down
  // later while someone's scrolled up reading history.
  useEffect(() => {
    const content = scrollContentRef.current
    if (!content) return
    let settled = false
    const observer = new ResizeObserver(() => {
      if (!settled) bottomRef.current?.scrollIntoView({ block: 'end' })
    })
    observer.observe(content)
    const timeout = setTimeout(() => { settled = true }, 1500)
    return () => { clearTimeout(timeout); observer.disconnect() }
  }, [channelId])

  // Keep the unread badge cleared while this channel is actually open — not
  // just at the moment it's clicked (ChatSidebar already does that for
  // instant feedback). Without this, a message arriving while you're already
  // looking at the conversation would flip the badge back on even though
  // you're staring right at it.
  useEffect(() => {
    if (!channelId || isLoading) return
    markChannelRead(channelId).catch(() => {})
  }, [channelId, isLoading, messages.length])

  // Deep-link from a chat notification (?message=id) — scroll to and briefly
  // highlight the target message once the thread has loaded, then clean the
  // query param off the URL. Mirrors CommentThread's ?comment= pattern.
  const deepLinkedId = searchParams.get('message')
  const [highlightedId, setHighlightedId] = useState(null)

  useEffect(() => {
    if (!deepLinkedId || isLoading) return
    if (!messages.some((m) => m.id === deepLinkedId)) return

    const el = document.getElementById(`chat-message-${deepLinkedId}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setHighlightedId(deepLinkedId)

    const timeout = setTimeout(() => {
      setHighlightedId(null)
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.delete('message')
          return next
        },
        { replace: true },
      )
    }, 2500)
    return () => clearTimeout(timeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkedId, isLoading, messages.length])

  // "@Full Name" (or email) token for the current user — distinguishes
  // mentions of me from mentions of anyone else when rendering message bodies.
  const myMentionName = useMemo(() => {
    const me = memberMap[user?.id]
    return me ? `@${me.full_name || me.email}` : null
  }, [memberMap, user?.id])

  // Members available to @mention. In a DM there's only one other person to
  // mention and no workspace to broadcast to, so skip both the full roster
  // and the @Everyone/@Important pseudo-mentions. In the shared workspace
  // room, offer everyone but the current user, with the two broadcast
  // pseudo-mentions pinned to the top.
  const mentionCandidates = useMemo(() => {
    if (channelType === 'dm') {
      const other = memberMap[otherUserId]
      return other
        ? [{ id: other.id, name: other.full_name || other.email || 'Unknown', avatar_url: other.avatar_url || null }]
        : []
    }
    return [
      ...SPECIAL_MENTIONS,
      ...Object.values(memberMap)
        .filter((m) => m.id !== user?.id)
        .map((m) => ({ id: m.id, name: m.full_name || m.email || 'Unknown', avatar_url: m.avatar_url || null })),
    ]
  }, [memberMap, user?.id, channelType, otherUserId])

  function mentionNamesFor(message) {
    // "@Everyone"/"@Important" aren't real uids, so they can't come from
    // mentioned_uids like a person mention — always offered as highlight
    // candidates instead; splitMentions only lights them up if the literal
    // text actually appears in this particular message's body.
    return [
      ...(message.mentioned_uids || [])
        .map((uid) => memberMap[uid])
        .filter(Boolean)
        .map((m) => `@${m.full_name || m.email}`),
      '@Everyone',
      '@Important',
    ]
  }

  // "@Everyone"/"@Important" broadcast to the whole workspace rather than the
  // people picked, so they send every known member id instead of their own
  // pseudo id (not a real uuid). The DM notification path ignores
  // mentioned_uids (see tg_notify_chat_message), so this only broadcasts in
  // the workspace channel.
  function handleSend({ body, mentions, references }) {
    const mentionedUids = mentions.some((m) => m.special)
      ? Object.keys(memberMap)
      : mentions.map((m) => m.id)
    // Refreshes this thread and the sidebar previews without waiting on the
    // realtime relay.
    return sendMessageAndRefresh({ channelId, body, mentionedUids, references })
  }

  async function handleDelete() {
    if (!deleting) return
    try {
      await deleteMessageAndRefresh({ id: deleting.id, channelId })
      toast.success('Message deleted')
    } catch (err) {
      toast.error(err.message || 'Failed to delete message')
    } finally {
      setDeleting(null)
    }
  }

  return (
    <div className="flex flex-1 flex-col min-h-0">
      <ScrollArea className="flex-1 min-h-0">
        <div ref={scrollContentRef} className="flex flex-col gap-4 max-w-5xl mx-auto px-4 pt-6 pb-3" aria-label="Messages">
          {isLoading ? (
            Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex gap-3">
                <Skeleton className="size-7 rounded-full shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-3 w-28" />
                  <Skeleton className="h-8 w-2/3 rounded-2xl" />
                </div>
              </div>
            ))
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
              <div className="mb-1 text-4xl leading-none select-none">👋</div>
              <p className="text-base font-normal text-foreground">No messages yet</p>
              <p className="text-sm text-muted-foreground">Say hello to get the conversation started.</p>
            </div>
          ) : (
            messages.map((m) => {
              const isOwn = m.author_user_id === user?.id
              return (
                <ChatMessageRow
                  key={m.id}
                  message={m}
                  author={memberMap[m.author_user_id]}
                  isOwn={isOwn}
                  canModify={isOwn}
                  canDelete={isOwn || (isAdmin && channelType === 'workspace')}
                  showRoleColor={channelType === 'workspace'}
                  mentionNames={mentionNamesFor(m)}
                  myMentionName={myMentionName}
                  memberMap={memberMap}
                  currentUserId={user?.id}
                  highlighted={m.id === highlightedId}
                  onReacted={invalidate}
                  onDeleted={setDeleting}
                  visibleTaskIds={visibleTaskIds}
                />
              )
            })
          )}
          <div ref={bottomRef} />
        </div>
      </ScrollArea>

      <div className="shrink-0 p-3">
        <MessageComposer
          // A fresh, focused draft for each channel, so a half-typed DM does
          // not leak into the team channel.
          key={channelId}
          autoFocus
          attachments
          onSend={handleSend}
          candidates={mentionCandidates}
          placeholder="Message the team… (@ to mention, / to attach)"
          label="Write a message"
          sendLabel="Send message"
          sendTooltip="Send"
          errorMessage="Failed to send message"
          rows={1}
          textareaClassName="min-h-10 max-h-40 field-sizing-content overflow-y-auto"
          sendClassName="bg-chat-self text-chat-self-foreground hover:bg-chat-self/90"
          className="max-w-5xl mx-auto"
        />
      </div>

      <AlertDialog open={!!deleting} onOpenChange={(v) => !v && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete message?</AlertDialogTitle>
            <AlertDialogDescription>
              This will remove the message from the conversation. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

export default ChatThread
