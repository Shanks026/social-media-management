import { MemberAvatar } from '@/components/MemberAvatar'
import { formatDate } from '@/lib/format'
import { useMemo, useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Pencil, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/context/AuthContext'
import { usePermissions } from '@/api/usePermissions'
import { useMemberMap } from '@/api/team'
import {
  useComments,
  useCreateComment,
  useDeleteComment,
  useRefreshCommentThread,
  updateComment,
  toggleReaction,
  REACTION_EMOJIS,
} from '@/api/comments'
import { Skeleton } from '@/components/ui/skeleton'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { splitMentions, MENTION_TEXT_CLASS, MY_MENTION_TEXT_CLASS } from '@/lib/mentions'
import { MessageComposer } from '@/components/composer/MessageComposer'
import { SYSTEM_ROLE_PALETTE } from '@/lib/team-roles'
import { groupReactions } from '@/lib/reactions'
import { ReactionPicker } from '@/components/thread/ReactionPicker'
import { reactWith } from '@/components/thread/reactWith'
import { InlineEditBox } from '@/components/thread/InlineEditBox'
import { DeleteMessageDialog } from '@/components/thread/DeleteMessageDialog'

// ─── Reactions ─────────────────────────────────────────────────────────────────

// Renders nothing (no wrapper, no spacing) when a comment has zero reactions —
// only comments that actually have reactions get the extra row.
function ReactionPillsRow({ reactions, memberMap, currentUserId, onToggle }) {
  const grouped = useMemo(
    () => groupReactions(reactions, memberMap, currentUserId),
    [reactions, memberMap, currentUserId],
  )

  if (grouped.length === 0) return null

  return (
    <div className="flex flex-wrap items-center gap-1 mt-1">
      {grouped.map((r) => (
        <Tooltip key={r.emoji}>
          <TooltipTrigger asChild>
            <button
              onClick={() => onToggle(r.emoji)}
              className={cn(
                'inline-flex items-center gap-1 rounded-full border border-transparent bg-muted px-1.5 py-0.5 text-[13px] transition-colors',
                r.reactedByMe
                  ? 'ring-2 ring-indigo-400'
                  : 'hover:border-border',
              )}
            >
              <span>{r.emoji}</span>
              {r.count > 1 && <span className="tabular-nums">{r.count}</span>}
            </button>
          </TooltipTrigger>
          <TooltipContent>{r.reactorNames}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  )
}

// ─── Single comment ──────────────────────────────────────────────────────────

function MentionedBody({ body, mentionNames, myMentionName }) {
  const segments = splitMentions(body, mentionNames)
  return (
    <p className="text-sm leading-relaxed text-foreground/80 mt-0.5 whitespace-pre-wrap wrap-break-word">
      {segments.map((seg, i) =>
        seg.isMention ? (
          <span
            key={i}
            className={myMentionName && seg.text === myMentionName ? MY_MENTION_TEXT_CLASS : MENTION_TEXT_CLASS}
          >
            {seg.text}
          </span>
        ) : (
          <span key={i}>{seg.text}</span>
        ),
      )}
    </p>
  )
}

function CommentRow({ comment, author, mentionNames, myMentionName, memberMap, canModify, currentUserId, highlighted, onEdited, onDeleted }) {
  const [editing, setEditing] = useState(false)
  const isDeleted = !!comment.deleted_at
  const isAuthor = comment.author_user_id === currentUserId
  const name = author?.full_name || author?.email || 'Unknown'
  const react = reactWith((emoji) => toggleReaction(comment.id, emoji), onEdited)

  async function saveEdit(body) {
    await updateComment(comment.id, body)
    onEdited()
    setEditing(false)
  }

  if (isDeleted) {
    return (
      <div id={`comment-${comment.id}`} className="flex gap-3 pb-5">
        <div className="size-7 rounded-full bg-muted shrink-0" />
        <p className="text-sm text-muted-foreground/60 italic self-center">
          This comment was deleted.
        </p>
      </div>
    )
  }

  return (
    <div
      id={`comment-${comment.id}`}
      className={cn(
        'flex gap-3 pb-5 group rounded-lg transition-colors duration-1000 -mx-2 px-2',
        highlighted && 'bg-indigo-50 dark:bg-indigo-950/40',
      )}
    >
      <MemberAvatar member={author} />

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 min-w-0">
          <span className={cn('text-sm font-medium truncate', SYSTEM_ROLE_PALETTE[author?.system_role]?.name)}>
            {name}
          </span>
          {isAuthor && (
            <span className="text-[10px] text-muted-foreground bg-muted rounded px-1 py-px shrink-0">
              You
            </span>
          )}
          <span className="text-[11px] text-muted-foreground/80 shrink-0 whitespace-nowrap">
            {formatDate(comment.created_at, 'relative')}
            {comment.updated_at && ' · edited'}
          </span>

          {/* Actions — react is open to everyone; edit/delete gated by canModify/isAuthor */}
          {!editing && (
            <span className="ml-auto flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
              <ReactionPicker emojis={REACTION_EMOJIS} onPick={react} />
              {canModify && isAuthor && (
                <button
                  onClick={() => setEditing(true)}
                  className="text-muted-foreground hover:text-foreground p-1"
                  title="Edit"
                  aria-label="Edit comment"
                >
                  <Pencil className="size-3.5" />
                </button>
              )}
              {canModify && (
                <button
                  onClick={() => onDeleted(comment)}
                  className="text-muted-foreground hover:text-destructive p-1"
                  title="Delete"
                  aria-label="Delete comment"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </span>
          )}
        </div>

        {editing ? (
          <InlineEditBox
            initialBody={comment.body}
            onSave={saveEdit}
            onCancel={() => setEditing(false)}
            errorMessage="Failed to update comment"
            rows={3}
            className="mt-1.5"
          />
        ) : (
          <MentionedBody body={comment.body} mentionNames={mentionNames} myMentionName={myMentionName} />
        )}

        {!editing && (
          <ReactionPillsRow
            reactions={comment.reactions}
            memberMap={memberMap}
            currentUserId={currentUserId}
            onToggle={react}
          />
        )}
      </div>
    </div>
  )
}

// ─── Thread ────────────────────────────────────────────────────────────────────

/**
 * `mentionAccessIds` — the set of user ids that can already see this entity.
 * Only tasks pass it: they are restricted (creator, assignee, past assignees,
 * admins) whereas posts and campaigns are visible workspace-wide, so leaving it
 * undefined keeps those threads offering one flat list as before.
 *
 * When supplied, the mention menu splits into people who already have access
 * and people who will be GRANTED it by being mentioned — the grant itself is
 * done server-side by tg_comment_adds_task_participants. Splitting the list is
 * the whole point: it turns "typing @ silently widened who can see this task"
 * into a labelled, deliberate choice.
 */
export function CommentThread({ entityType, entityId, composerPosition = 'bottom', mentionAccessIds }) {
  const { user } = useAuth()
  const { isAdmin } = usePermissions()
  const { mutateAsync: postComment } = useCreateComment()
  const { mutateAsync: removeComment } = useDeleteComment()
  const invalidate = useRefreshCommentThread({ entityType, entityId })
  const { data: comments = [], isLoading } = useComments({ entityType, entityId })
  const memberMap = useMemberMap()
  const [searchParams, setSearchParams] = useSearchParams()

  const [deleting, setDeleting] = useState(null)

  // Deep-link from a comment_added notification (?comment=id) — scroll to and
  // briefly highlight the target comment once the thread has loaded, then clean
  // the query param off the URL so a refresh doesn't keep re-triggering it.
  const deepLinkedId = searchParams.get('comment')
  const [highlightedId, setHighlightedId] = useState(null)

  useEffect(() => {
    if (!deepLinkedId || isLoading) return
    if (!comments.some((c) => c.id === deepLinkedId)) return

    const el = document.getElementById(`comment-${deepLinkedId}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setHighlightedId(deepLinkedId)

    const timeout = setTimeout(() => {
      setHighlightedId(null)
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.delete('comment')
          return next
        },
        { replace: true },
      )
    }, 2500)
    return () => clearTimeout(timeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkedId, isLoading, comments.length])

  // "@Full Name" (or email) token for the current user — used to distinguish
  // mentions of me from mentions of anyone else when rendering comment bodies.
  const myMentionName = useMemo(() => {
    const me = memberMap[user?.id]
    return me ? `@${me.full_name || me.email}` : null
  }, [memberMap, user?.id])

  // Members available to @mention (everyone but the current user)
  const mentionCandidates = useMemo(
    () =>
      Object.values(memberMap)
        .filter((m) => m.id !== user?.id)
        .map((m) => ({
          id: m.id,
          name: m.full_name || m.email || 'Unknown',
          avatar_url: m.avatar_url || null,
        })),
    [memberMap, user?.id],
  )

  function mentionNamesFor(comment) {
    return (comment.mentioned_uids || [])
      .map((uid) => memberMap[uid])
      .filter(Boolean)
      .map((m) => `@${m.full_name || m.email}`)
  }

  // `composerPosition`: 'bottom' (default, unchanged from every existing
  // caller) keeps posts/campaigns' current chat layout — a caller-provided
  // fixed-height box, composer after the feed, oldest comment first. 'top'
  // is what tasks use — the YouTube/Jira layout: composer first (and
  // visually minimal, not a chat bubble — see `minimalComposer` below), no
  // box or fixed height at all (the page just scrolls, like every real
  // comment section), newest comment first since it lands right under what
  // you just wrote instead of at the bottom of a long list.
  //
  // Two boxed, height-managed variants ('sticky-bottom', then a fixed
  // 600px box before that) were tried and dropped for tasks along the way —
  // natural page flow turned out to need none of that machinery.
  const composerOnTop = composerPosition === 'top'

  // Newest-first only for 'top': it reads correctly right under a composer
  // that's also at the top. 'bottom' keeps posts/campaigns' existing
  // oldest-first order untouched.
  const orderedComments = useMemo(
    () => (composerOnTop ? [...comments].reverse() : comments),
    [comments, composerOnTop],
  )

  const feedContent = (
    <div className="px-1" aria-label="Comments">
      {isLoading ? (
        <div className="space-y-4 py-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="flex gap-3">
              <Skeleton className="size-7 rounded-full shrink-0" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-3.5 w-2/3" />
              </div>
            </div>
          ))}
        </div>
      ) : comments.length === 0 ? (
        <div className="flex flex-col items-center justify-center text-center py-14 gap-2">
          <div className="text-4xl leading-none select-none mb-1">💬</div>
          <p className="text-base font-normal text-foreground">No comments yet</p>
          <p className="text-sm text-muted-foreground">
            Start the discussion — leave a note for your team.
          </p>
        </div>
      ) : (
        orderedComments.map((c) => (
          <CommentRow
            key={c.id}
            comment={c}
            author={memberMap[c.author_user_id]}
            mentionNames={mentionNamesFor(c)}
            myMentionName={myMentionName}
            memberMap={memberMap}
            currentUserId={user?.id}
            canModify={c.author_user_id === user?.id || isAdmin}
            highlighted={c.id === highlightedId}
            onEdited={invalidate}
            onDeleted={setDeleting}
          />
        ))
      )}
    </div>
  )

  // 'bottom' (legacy default, posts/campaigns): needs an internally-scrolling
  // region because it's meant to sit in a caller-provided fixed-height box.
  // 'top': no such box — the whole page scrolls instead, Jira/YouTube style.
  const feed = composerOnTop ? (
    feedContent
  ) : (
    <ScrollArea className="flex-1 min-h-0">{feedContent}</ScrollArea>
  )

  const composer = (
    <MessageComposer
      // A fresh draft for each entity.
      key={`${entityType}:${entityId}`}
      onSend={({ body, mentions }) =>
        postComment({ entityType, entityId, body, mentionedUids: mentions.map((m) => m.id) })
      }
      candidates={mentionCandidates}
      accessIds={mentionAccessIds}
      placeholder="Write a comment… (@ to mention)"
      label="Write a comment"
      sendLabel="Post comment"
      errorMessage="Failed to post comment"
      menuDirection={composerOnTop ? 'down' : 'up'}
      className={composerOnTop ? 'pb-3' : 'pt-3 mt-1'}
    />
  )

  return (
    <div className={cn('flex flex-col', composerOnTop ? 'gap-4' : 'h-full min-h-0')}>
      {composerOnTop ? (
        <>
          {composer}
          {feed}
        </>
      ) : (
        <>
          {feed}
          {composer}
        </>
      )}

      <DeleteMessageDialog
        target={deleting}
        noun="comment"
        place="the thread"
        onDelete={(c) => removeComment({ id: c.id, entityType, entityId })}
        onClose={() => setDeleting(null)}
      />
    </div>
  )
}

export default CommentThread
