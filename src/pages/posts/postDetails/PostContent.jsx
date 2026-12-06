import { PlatformIcon } from '@/components/PlatformIcon'
import { platformLabel, platformLogo } from '@/lib/domain/platforms'
import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { format, formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import {
  Loader2,
  Plus,
  Pencil,
  AlertCircle,
  FileText,
  ChevronLeft,
  ChevronRight,
  Eye,
  CheckCircle2,
  Trash2,
  History,
  MessageSquare,
  Play,
  MoreHorizontal,
  CircleDot,
  Building2,
  Megaphone,
  CalendarClock,
  CalendarPlus,
  Share2,
  UserRound,
  UserRoundPen,
  GitBranch,
  RefreshCw,
  Send,
  PackageCheck,
  SendHorizonal,
  ShieldCheck,
  MessageSquareWarning,
  RotateCcw,
} from 'lucide-react'

// UI Components
import { MemberAvatar } from '@/components/MemberAvatar'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

// Custom Components & API
import { useDeletePostMedia } from '@/api/posts'
import { useTeamMembers } from '@/api/team'
import { useAuth } from '@/context/AuthContext'
import { renderCaption } from '@/components/deliverables/caption'
import { isDocumentUrl, getDocumentExtension, getDocumentPreviewUrl } from '@/lib/media'
import { DELETABLE_STATUSES, canEditContent, displayStatus } from '@/lib/domain/deliverableStatus'
import StatusBadge from '@/components/StatusBadge'
import { cn } from '@/lib/utils'
import SocialMediaPreview from '../socialMediaPreview/SocialMediaPreview'
import PostLinkedTasks from '@/components/tasks/PostLinkedTasks'
import VersionHistorySheet from './VersionSidebar'
import { CommentThread } from '@/components/comments/CommentThread'
import { useCommentCount } from '@/api/comments'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'

import { ClientLogo } from '@/components/ClientLogo'
import { RecordCustomFields } from '@/components/customFields/RecordCustomFields'
/**
 * Utility: Media Type Check
 */
function AuthorChip({ member }) {
  if (!member) return null
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <MemberAvatar member={member} size="size-5" className="text-[9px]" />
      <span className="truncate">{member.full_name}</span>
    </span>
  )
}

/**
 * One attribute row of the record sidebar, Attio style (the task page's
 * sidebar uses the same): an icon and a muted label, then the value.
 */
function MetaItem({ icon: Icon, label, children, top = false }) {
  // `top`: for a value that runs to two lines, the label lines up with its
  // first line instead of floating in the middle.
  return (
    <div className={cn('grid min-h-8 grid-cols-[124px_1fr] gap-x-2 py-0.5', top ? 'items-start' : 'items-center')}>
      <dt className={cn('flex items-center gap-2 text-[13px] text-muted-foreground', top && 'h-8')}>
        {Icon && <Icon className="size-3.5 shrink-0" />}
        {label}
      </dt>
      <dd className="flex min-w-0 items-center gap-1.5 text-[13px] text-foreground">{children}</dd>
    </div>
  )
}

/**
 * Minimal status/feedback note — a plain left-border quote (accent color
 * only, no background fill or colored body text). Used in place of the old
 * filled alert boxes; `accent` keeps each status's color on the border only.
 */
function StatusNote({ title, children, className, accent = 'border-border' }) {
  return (
    <div className={cn('max-w-2xl space-y-0.5 border-l-2 py-0.5 pl-3', accent, className)}>
      <p className="text-[13px] font-medium text-foreground">{title}</p>
      <div className="text-[13px] leading-relaxed text-muted-foreground">{children}</div>
    </div>
  )
}

const isVideoSource = (url) => {
  if (!url) return false
  const videoExtensions = ['.mp4', '.mov', '.webm', '.ogg', '.m4v']
  return (
    videoExtensions.some((ext) => url.toLowerCase().includes(ext)) ||
    url.includes('video') ||
    url.startsWith('blob:')
  )
}

/**
 * Platform pill — icon + label, mirroring the create-deliverable dialog.
 */
function PlatformBadge({ name }) {
  return (
    <span className="inline-flex h-[22px] items-center gap-1.5 rounded-md bg-muted px-1.5 text-xs text-foreground/80">
      <img
        src={platformLogo(name)}
        alt=""
        className="size-3.5 shrink-0 object-contain"
        onError={(e) => (e.target.style.display = 'none')}
      />
      {platformLabel(name)}
    </span>
  )
}

/**
 * Shared Media Component
 */
const MediaItem = ({ url, className, isPreview = false }) => {
  const isVideo = isVideoSource(url)
  const isDoc = isDocumentUrl(url)

  if (isDoc) {
    if (isPreview) {
      const previewUrl = getDocumentPreviewUrl(url)
      if (previewUrl) {
        return <iframe src={previewUrl} title="Document preview" className="w-full h-full border-0" />
      }
      return (
        <div className="flex flex-col items-center justify-center h-full gap-3 text-white/70">
          <FileText className="size-12 opacity-40" />
          <p className="text-sm opacity-60">Preview not available</p>
          <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs underline opacity-70 hover:opacity-100">
            Open file
          </a>
        </div>
      )
    }
    const ext = getDocumentExtension(url)
    return (
      <div className={cn('h-full w-full flex flex-col items-center justify-center gap-1.5 bg-muted/60 p-2', className)}>
        <FileText className="h-7 w-7 text-muted-foreground shrink-0" />
        <p className="text-[10px] font-medium text-muted-foreground uppercase">{ext}</p>
      </div>
    )
  }

  if (isVideo) {
    return (
      <div
        className={cn(
          'relative bg-black flex items-center justify-center',
          'h-full w-full',
          className,
        )}
      >
        <video
          src={url}
          className={cn(
            'h-full w-full',
            isPreview ? 'object-contain' : 'object-cover',
          )}
          muted={!isPreview}
          controls={isPreview}
          autoPlay={isPreview}
          loop={!isPreview}
          playsInline
        />
        {!isPreview && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/20 pointer-events-none">
            <div className="bg-white/20 backdrop-blur-md p-2 rounded-full shadow-sm">
              <Play className="text-white h-4 w-4 fill-current" />
            </div>
          </div>
        )}
      </div>
    )
  }
  return (
    <img
      src={url}
      alt="Media Asset"
      className={cn(
        'h-full w-full',
        isPreview ? 'object-contain' : 'object-cover',
        className,
      )}
    />
  )
}

export default function PostContent({
  post,
  isInternal,
  canSendDeliverables,
  initialTab = 'content',
  versions = [],
  clientId,
  onSendForApproval,
  onApproveAndSchedule,
  onPublish,
  onPublishPlatform,
  onCreateRevision,
  isRevisionPending,
  isApprovalPending,
  isPublishPending,
  publishingPlatformId,
  isApproveSchedulePending,
  onEdit,
  onDelete,
  onResendLink,
  isResendingLink,
  onRefresh,
  onMarkDelivered,
  isMarkDeliveredPending,
  // Phase 5: internal approval loop
  onSubmitForApproval,
  isSubmitPending,
  onApproveInternally,
  isApproveInternallyPending,
  onRequestChanges,
}) {
  const { user } = useAuth()
  const { data: members = [] } = useTeamMembers()
  const creator = members.find(m => m.member_user_id === post.created_by)
  const submitter = post.submitted_by ? members.find(m => m.member_user_id === post.submitted_by) : null
  const updater = post.updated_by ? members.find(m => m.member_user_id === post.updated_by) : null
  // States
  const [isPreviewOpen, setIsPreviewOpen] = useState(false)
  const [isSocialPreviewOpen, setIsSocialPreviewOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [mediaToDelete, setMediaToDelete] = useState(null)
  const [tab, setTab] = useState(initialTab)
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  const { data: commentCount = 0 } = useCommentCount({ entityType: 'post', entityId: post.actual_post_id })

  const isSocialPost = (post.platforms?.length ?? 0) > 0
  // Editable until it goes to the Client; a Member while drafting and when
  // changes were requested. The database enforces the same rule.
  const canEdit = canEditContent(post.status, { isAdmin: canSendDeliverables })
  // Delete authorization mirrors the posts RLS DELETE policy so the button never
  // offers an action RLS would reject: owner/admin (canSendDeliverables) can
  // delete in any status; a member can delete only their own deliverable and
  // only before a commitment (DRAFT/SUBMITTED/ARCHIVED).
  const isDeliverableCreator =
    !!post.deliverable_creator_id && post.deliverable_creator_id === user?.id
  const canDelete =
    canSendDeliverables ||
    (isDeliverableCreator && DELETABLE_STATUSES.includes(post.status))
  // Owner/admin send to client from DRAFT (bypass) or READY (post-internal-approval)
  const canSendForApproval = ['DRAFT', 'READY'].includes(post.status) && !!post.content && canSendDeliverables
  // Owner/admin approve & schedule from DRAFT (bypass) or READY (post-internal-approval)
  const canApproveAndSchedule = ['DRAFT', 'READY'].includes(post.status) && !!post.content && canSendDeliverables

  const handlePrev = useCallback(() => {
    setActiveIndex((p) => (p === 0 ? post.media_urls.length - 1 : p - 1))
  }, [post.media_urls])
  const handleNext = useCallback(() => {
    setActiveIndex((p) => (p === post.media_urls.length - 1 ? 0 : p + 1))
  }, [post.media_urls])

  // Keyboard Navigation
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!isPreviewOpen || (post.media_urls?.length ?? 0) <= 1) return
      if (e.key === 'ArrowLeft') handlePrev()
      if (e.key === 'ArrowRight') handleNext()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isPreviewOpen, post.media_urls, handlePrev, handleNext])

  const deleteMediaMutation = useDeletePostMedia({
    onSuccess: () => {
      toast.success('Media removed')
      setMediaToDelete(null)
    },
  })

  const formatDate = (date) => (date ? format(new Date(date), "d MMM yyyy '·' h:mm a") : '')

  // The single date worth surfacing in the meta grid. Skipped entirely when
  // per-platform schedules exist — the Publish Plan grid lists them all.
  const dateCell = (() => {
    if (post.status === 'PUBLISHED')
      return {
        label: 'Published',
        icon: <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" />,
        value: post.published_at || post.updated_at,
      }
    if (post.platform_schedules || !post.target_date) return null
    if (post.status === 'SCHEDULED')
      return {
        label: 'Scheduled for',
        icon: null,
        value: post.target_date,
      }
    if (post.status === 'APPROVED')
      return {
        label: 'Deadline',
        icon: null,
        value: post.target_date,
      }
    return {
      label: 'Target date',
      icon: null,
      value: post.target_date,
    }
  })()

  return (
    <div className="flex min-w-0 flex-1 flex-col lg:min-h-[calc(100svh-3rem)] lg:flex-row">
    <div className="min-w-0 flex-1 space-y-6 px-4 pt-6 pb-20 md:px-6">
      {/* Record header: name, what it is, and the actions for its state */}
      <div className="flex flex-col items-start justify-between gap-4 md:flex-row">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline gap-2">
            <h1 className="truncate text-xl leading-8 font-semibold tracking-tight text-foreground">
              {post.title || 'Untitled draft'}
            </h1>
            <span className="shrink-0 font-mono text-xs text-muted-foreground">v{post.version_number}</span>
          </div>
          <p className="text-[13px] text-muted-foreground">
            {post.clients?.name ? `Deliverable for ${post.clients.name}` : 'Deliverable'}
            {post.campaign?.name && ` · ${post.campaign.name}`}
          </p>
        </div>

        {/* 🛠️ Consolidated Button Group */}
        <div className="flex shrink-0 items-center gap-1.5 [&_[data-slot=button]]:h-8">
          {/* Resend Link + Refresh — PENDING_APPROVAL only */}
          {post.status === 'PENDING_APPROVAL' && (
            <>
              <Button
                size="sm"
                onClick={onResendLink}
                disabled={isResendingLink}
                className="gap-1.5"
                title="Resend approval link to client"
              >
                <Send size={13} className={isResendingLink ? 'animate-pulse' : ''} />
                {isResendingLink ? 'Resending...' : 'Resend Link'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={onRefresh}
                className="gap-1.5 text-muted-foreground hover:text-foreground"
                title="Refresh Status"
              >
                <RefreshCw size={13} />
              </Button>
            </>
          )}

          {/* Phase 5: MEMBER + DRAFT → Submit for Internal Approval (own posts only) */}
          {post.status === 'DRAFT' && !canSendDeliverables && post.created_by === user?.id && (
            <Button
              size="sm"
              disabled={!post.content || isSubmitPending}
              onClick={onSubmitForApproval}
              className="hidden sm:inline-flex gap-1.5 font-semibold"
            >
              {isSubmitPending ? <Loader2 size={13} className="animate-spin" /> : <SendHorizonal size={13} />}
              Submit for Approval
            </Button>
          )}

          {/* Phase 5: MEMBER + CHANGES_REQUESTED → Resubmit (own posts only) */}
          {post.status === 'CHANGES_REQUESTED' && !canSendDeliverables && post.created_by === user?.id && (
            <Button
              size="sm"
              disabled={!post.content || isSubmitPending}
              onClick={onSubmitForApproval}
              className="hidden sm:inline-flex gap-1.5 font-semibold"
            >
              {isSubmitPending ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
              Resubmit
            </Button>
          )}

          {/* Phase 5: OWNER/ADMIN + SUBMITTED → Approve or Request Changes */}
          {post.status === 'SUBMITTED' && canSendDeliverables && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={onRequestChanges}
                className="hidden sm:inline-flex gap-1.5"
              >
                <MessageSquareWarning size={13} />
                Request Changes
              </Button>
              <Button
                size="sm"
                disabled={isApproveInternallyPending}
                onClick={onApproveInternally}
                className="hidden sm:inline-flex gap-1.5 font-semibold"
              >
                {isApproveInternallyPending ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
                Approve
              </Button>
            </>
          )}

          {/* OWNER/ADMIN: DRAFT (bypass) or READY (post-internal) → Approve & Schedule / Send for Approval */}
          {(post.status === 'DRAFT' || post.status === 'READY') && canSendDeliverables &&
            (isInternal ? (
              <Button
                size="sm"
                disabled={!canApproveAndSchedule || isApproveSchedulePending}
                onClick={onApproveAndSchedule}
                className="hidden sm:inline-flex gap-1.5 font-semibold"
              >
                {isApproveSchedulePending ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={13} />
                )}
                {isSocialPost ? 'Approve & Schedule' : 'Approve'}
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={!canSendForApproval || isApprovalPending}
                onClick={onSendForApproval}
                className="hidden sm:inline-flex gap-1.5 font-semibold"
              >
                {isApprovalPending ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={13} />
                )}
                Send for Approval
              </Button>
            ))}

          {/* SCHEDULED — Publish Now */}
          {post.status === 'SCHEDULED' && !post.platform_schedules && isSocialPost && (
            <Button
              size="sm"
              disabled={isPublishPending}
              onClick={onPublish}
              className="hidden sm:inline-flex gap-1.5 font-semibold"
            >
              {isPublishPending ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Play size={13} />
              )}
              Publish Now
            </Button>
          )}

          {/* NEEDS_REVISION — external only */}
          {post.status === 'NEEDS_REVISION' && (
            <Button
              size="sm"
              onClick={onCreateRevision}
              disabled={isRevisionPending}
              className="hidden sm:inline-flex gap-1.5 font-semibold"
            >
              {isRevisionPending ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Plus size={13} />
              )}
              Create New Version
            </Button>
          )}

          {/* APPROVED — Mark as Delivered */}
          {post.status === 'APPROVED' && (
            <Button
              size="sm"
              onClick={onMarkDelivered}
              disabled={isMarkDeliveredPending}
              className="hidden sm:inline-flex gap-1.5 font-semibold"
            >
              {isMarkDeliveredPending ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <PackageCheck size={13} />
              )}
              Mark as Delivered
            </Button>
          )}


          {/* More Actions dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" className="size-8" aria-label="More actions">
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <div className="sm:hidden">
                {/* Member: DRAFT → Submit (own posts only) */}
                {post.status === 'DRAFT' && !canSendDeliverables && post.created_by === user?.id && (
                  <DropdownMenuItem onClick={onSubmitForApproval} disabled={!post.content || isSubmitPending}>
                    <SendHorizonal size={14} className="mr-2" /> Submit for Approval
                  </DropdownMenuItem>
                )}
                {/* Member: CHANGES_REQUESTED → Resubmit (own posts only) */}
                {post.status === 'CHANGES_REQUESTED' && !canSendDeliverables && post.created_by === user?.id && (
                  <DropdownMenuItem onClick={onSubmitForApproval} disabled={!post.content || isSubmitPending}>
                    <RotateCcw size={14} className="mr-2" /> Resubmit
                  </DropdownMenuItem>
                )}
                {/* Owner/Admin: SUBMITTED → Approve or Request Changes */}
                {post.status === 'SUBMITTED' && canSendDeliverables && (
                  <>
                    <DropdownMenuItem onClick={onApproveInternally} disabled={isApproveInternallyPending}>
                      <ShieldCheck size={14} className="mr-2" /> Approve
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={onRequestChanges}>
                      <MessageSquareWarning size={14} className="mr-2" /> Request Changes
                    </DropdownMenuItem>
                  </>
                )}
                {/* Owner/Admin: DRAFT or READY */}
                {(post.status === 'DRAFT' || post.status === 'READY') && canSendDeliverables &&
                  (isInternal ? (
                    <DropdownMenuItem onClick={onApproveAndSchedule} disabled={!canApproveAndSchedule}>
                      <CheckCircle2 size={14} className="mr-2" />
                      {isSocialPost ? 'Approve & Schedule' : 'Approve'}
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onClick={onSendForApproval} disabled={!canSendForApproval}>
                      <CheckCircle2 size={14} className="mr-2" /> Send for Approval
                    </DropdownMenuItem>
                  ))}
                {post.status === 'SCHEDULED' && !post.platform_schedules && isSocialPost && (
                  <DropdownMenuItem onClick={onPublish}>
                    <Play size={14} className="mr-2" /> Publish Now
                  </DropdownMenuItem>
                )}
                {post.status === 'APPROVED' && (
                  <DropdownMenuItem onClick={onMarkDelivered} disabled={isMarkDeliveredPending}>
                    <PackageCheck size={14} className="mr-2" /> Mark as Delivered
                  </DropdownMenuItem>
                )}
              </div>

              {isSocialPost && (
                <DropdownMenuItem onClick={() => setIsSocialPreviewOpen(true)}>
                  <Eye size={14} className="mr-2" /> Social Media Preview
                </DropdownMenuItem>
              )}

              <DropdownMenuItem onClick={() => setIsHistoryOpen(true)}>
                <History size={14} className="mr-2" /> Version history
              </DropdownMenuItem>

              {canEdit && (
                <DropdownMenuItem onClick={onEdit}>
                  <Pencil size={14} className="mr-2" /> Edit Details
                </DropdownMenuItem>
              )}

              <DropdownMenuItem disabled={!canDelete} variant="destructive" onClick={onDelete}>
                <Trash2 size={14} className="mr-2" /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList variant="underline">
          <TabsTrigger value="content">
            <FileText className="size-3.5" /> Content
          </TabsTrigger>
          <TabsTrigger value="comments">
            <MessageSquare className="size-3.5" /> Comments
            {commentCount > 0 && <span className="text-xs tabular-nums text-muted-foreground">{commentCount}</span>}
          </TabsTrigger>
        </TabsList>

        {/* composerPosition="top", as on the task page: composer first,
            newest comment under it, scrolling with the page. */}
        <TabsContent value="comments" className="pt-5">
          <CommentThread entityType="post" entityId={post.actual_post_id} composerPosition="top" />
        </TabsContent>

        <TabsContent value="content" className="pt-5">
      {/* Body: what the Client will see */}
      <div className="space-y-6">
        <div className="min-w-0 space-y-6">
          {/* Per-platform schedule grid — stays in the main column because it
              carries the per-platform Publish buttons. */}
          {post.platform_schedules && post.status !== 'PUBLISHED' && (
            <div className="space-y-2">
              <p className="text-[13px] font-medium text-foreground">Publish plan</p>
              {Object.entries(post.platform_schedules).map(
                ([platformId, { scheduled_at, published_at }]) => (
                  <div key={platformId} className="flex h-9 items-center gap-3 border-b last:border-b-0">
                    <PlatformIcon platform={platformId} size={18} />
                    <span className="w-[110px] shrink-0 text-[13px] font-medium">
                      {platformLabel(platformId)}
                    </span>
                    <span className="flex-1 text-[13px] text-muted-foreground">
                      {format(new Date(scheduled_at), "d MMM yyyy '·' h:mm a")}
                    </span>
                    {published_at ? (
                      <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
                    ) : post.status === 'SCHEDULED' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-3 text-xs gap-1 shrink-0"
                        disabled={!!publishingPlatformId}
                        onClick={() => onPublishPlatform?.(platformId)}
                      >
                        {publishingPlatformId === platformId ? (
                          <Loader2 size={11} className="animate-spin" />
                        ) : (
                          <Play size={11} />
                        )}
                        Publish
                      </Button>
                    ) : null}
                  </div>
                ),
              )}
            </div>
          )}

          {/* Phase 5: SUBMITTED — member perspective */}
          {post.status === 'SUBMITTED' && !canSendDeliverables && (
            <StatusNote title="Awaiting Internal Review" accent="border-amber-500">
              This deliverable has been submitted and is waiting for an owner or admin to review it.
            </StatusNote>
          )}

          {/* Phase 5: CHANGES_REQUESTED — member sees internal feedback */}
          {post.status === 'CHANGES_REQUESTED' && (
            <StatusNote title="Changes Requested" accent="border-rose-500">
              {post.admin_notes || 'Edit this deliverable and resubmit when ready.'}
            </StatusNote>
          )}

          {/* Phase 5: READY — owner/admin can now send to client */}
          {post.status === 'READY' && canSendDeliverables && (
            <StatusNote title="Internally Approved" accent="border-violet-500">
              This deliverable has passed internal review. You can now send it to the client or schedule it.
            </StatusNote>
          )}

          {/* Client feedback — shown inline instead of a separate alert */}
          {post.status === 'NEEDS_REVISION' && (
            <StatusNote
              title={`Feedback from ${post.posts?.clients?.name || 'the client'}`}
              accent="border-pink-500"
            >
              <span className="italic">
                {post.client_notes ? `“${post.client_notes}”` : 'No feedback notes were provided for this revision request.'}
              </span>
              {post.updated_at && (
                <span className="block mt-1 text-xs text-muted-foreground/70 not-italic">
                  {formatDistanceToNow(new Date(post.updated_at), { addSuffix: true })}
                </span>
              )}
            </StatusNote>
          )}

          {/* An archived Version: say so, and quote the Client's feedback when
              it was archived because they asked for changes. */}
          {post.status === 'ARCHIVED' && (
            <StatusNote title="Archived version" accent="border-slate-400">
              {versions[0] && versions[0].id !== post.id
                ? `Version ${versions[0].version_number} replaced this one.`
                : 'This deliverable is archived.'}
              {post.client_notes && (
                <span className="mt-1.5 block">
                  {post.clients?.name || 'The client'} wrote:{' '}
                  <span className="italic text-foreground">“{post.client_notes}”</span>
                </span>
              )}
            </StatusNote>
          )}

          {post.status === 'DELIVERED' && (
            <StatusNote title="Delivered" accent="border-teal-500">
              This deliverable has been marked as delivered and is now complete.
              {post.admin_notes && (
                <span> Note: <em>{post.admin_notes}</em></span>
              )}
            </StatusNote>
          )}

          {/* Media Grid */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {post.media_urls?.map((url, i) => (
              <div
                key={url}
                className="group relative aspect-square cursor-zoom-in overflow-hidden rounded-lg border bg-muted"
                onClick={() => {
                  setActiveIndex(i)
                  setIsPreviewOpen(true)
                }}
              >
                <MediaItem
                  url={url}
                  className="transition group-hover:brightness-50"
                />
                {canEdit && (
                  <button
                    disabled={deleteMediaMutation.isPending}
                    onClick={(e) => {
                      e.stopPropagation()
                      setMediaToDelete(url)
                    }}
                    aria-label="Remove media"
                    className="absolute top-2 right-2 z-10 rounded-md bg-background/90 p-1.5 text-destructive opacity-0 shadow-sm transition-opacity group-hover:opacity-100 hover:bg-background"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
                <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 pointer-events-none">
                  <Eye size={20} className="text-white" />
                </div>
              </div>
            ))}
          </div>

          <p className="max-w-3xl text-sm leading-relaxed whitespace-pre-wrap text-foreground">
            {renderCaption(post.content)}
          </p>

        </div>

      </div>

        </TabsContent>
      </Tabs>

      {/* Media Dialogs (Preview & Delete) */}
      <Dialog open={isPreviewOpen} onOpenChange={setIsPreviewOpen}>
        {/* Added sm:max-w-[85vw] to override default shadcn max-width constraints */}
        <DialogContent className="max-w-[85] sm:max-w-[85vw] md:max-w-[85vw] w-[85vw] h-[85vh] p-0 bg-transparent border-none shadow-none focus:outline-none flex items-center justify-center">
          <div className="relative flex items-center justify-center rounded-2xl bg-black/95 overflow-hidden shadow-2xl border border-white/10 w-full h-full">
            {post.media_urls?.[activeIndex] && (
              <MediaItem
                key={post.media_urls[activeIndex]}
                url={post.media_urls[activeIndex]}
                isPreview={true}
              />
            )}

            {/* Navigation Overlay */}
            {post.media_urls?.length > 1 && (
              <>
                <div className="absolute inset-0 flex items-center justify-between pointer-events-none px-4 lg:px-12">
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      handlePrev()
                    }}
                    className="pointer-events-auto p-3 rounded-full bg-black/50 text-white hover:bg-black/70 backdrop-blur-sm transition-all hover:scale-110"
                  >
                    <ChevronLeft className="h-8 w-8" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      handleNext()
                    }}
                    className="pointer-events-auto p-3 rounded-full bg-black/50 text-white hover:bg-black/70 backdrop-blur-sm transition-all hover:scale-110"
                  >
                    <ChevronRight className="h-8 w-8" />
                  </button>
                </div>

                {/* Counter */}
                <div className="absolute top-8 right-8 pointer-events-none">
                  <Badge className="bg-black/50 text-white border-white/10 backdrop-blur-md px-4 py-2 text-sm font-mono">
                    {activeIndex + 1} / {post.media_urls.length}
                  </Badge>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!mediaToDelete}
        onOpenChange={(o) => !o && setMediaToDelete(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertCircle size={20} /> Delete Media Asset
            </DialogTitle>
            <DialogDescription>Permanently remove this file?</DialogDescription>
          </DialogHeader>
          <div className="aspect-video relative rounded-lg overflow-hidden border bg-muted my-2">
            {mediaToDelete && <MediaItem url={mediaToDelete} />}
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="ghost" onClick={() => setMediaToDelete(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteMediaMutation.mutate({
                  versionId: post.id,
                  url: mediaToDelete,
                  mediaUrls: post.media_urls,
                })}
              disabled={deleteMediaMutation.isPending}
            >
              {deleteMediaMutation.isPending && (
                <Loader2 className="animate-spin mr-2 h-4 w-4" />
              )}{' '}
              Delete Asset
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <VersionHistorySheet
        open={isHistoryOpen}
        onOpenChange={setIsHistoryOpen}
        versions={versions}
        currentVersionId={post.id}
        clientId={clientId}
        members={members}
      />

      <SocialMediaPreview
        isOpen={isSocialPreviewOpen}
        onOpenChange={setIsSocialPreviewOpen}
        post={post}
        client={post.clients}
      />
    </div>

    {/* Record sidebar, full height, Attio style. The date row is left out when
        per-platform schedules exist; the Publish plan lists them. It stays
        visible on every tab. */}
    {(
      <aside className="w-full shrink-0 border-t lg:w-[360px] lg:border-t-0 lg:border-l">
        <div className="space-y-6 px-4 py-6 md:px-6 lg:sticky lg:top-12">
          <section>
            <h2 className="mb-2 flex h-7 items-center text-[13px] font-medium text-foreground">Details</h2>
            <dl>
              <MetaItem icon={CircleDot} label="Status">
                <StatusBadge status={displayStatus(post)} size="sm" />
              </MetaItem>
              {post.clients?.name && (
                <MetaItem icon={Building2} label="Client">
                  <ClientLogo client={post.clients} size="size-5" />
                  <span className="truncate">{post.clients.name}</span>
                </MetaItem>
              )}
              {post.campaign?.name && (
                <MetaItem icon={Megaphone} label="Campaign">
                  <Link
                    to={`/campaigns/${post.campaign.id}`}
                    className="-ml-1.5 truncate rounded-md px-1.5 py-1 transition-colors hover:bg-muted/70"
                  >
                    {post.campaign.name}
                  </Link>
                </MetaItem>
              )}
              {dateCell && (
                <MetaItem icon={CalendarClock} label={dateCell.label}>
                  {dateCell.icon}
                  {formatDate(dateCell.value)}
                </MetaItem>
              )}
              <MetaItem icon={GitBranch} label="Version" top>
                <span className="flex flex-col items-start gap-0.5 pt-1.5 pb-1 leading-5">
                  <span>
                    Version {post.version_number}
                    {versions.length > 1 && <span className="text-muted-foreground"> of {versions.length}</span>}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsHistoryOpen(true)}
                    className="text-xs text-muted-foreground underline decoration-dotted decoration-muted-foreground/60 underline-offset-[3px] transition-colors hover:text-foreground hover:decoration-foreground"
                  >
                    View history
                  </button>
                </span>
              </MetaItem>
              {post.platforms?.length > 0 && (
                <MetaItem icon={Share2} label="Platforms">
                  <span className="flex flex-wrap items-center gap-1.5 py-1">
                    {[].concat(post.platforms).map((p) => (
                      <PlatformBadge key={p} name={p} />
                    ))}
                  </span>
                </MetaItem>
              )}
            </dl>
          </section>

          {/* The Deliverable's Custom fields (#322): any workspace user edits a
              Deliverable, so anyone fills them on a Plan with Custom fields. */}
          <RecordCustomFields
            recordType="deliverable"
            recordId={post.actual_post_id}
            values={post.custom_fields}
            canEditRecord
            title="Custom fields"
            className="border-t pt-4"
          />

          <PostLinkedTasks postId={post.actual_post_id} className="border-t pt-4" />

          <section className="border-t pt-4">
            <h2 className="mb-2 flex h-7 items-center text-[13px] font-medium text-foreground">Record</h2>
            <dl>
              {creator && (
                <MetaItem icon={UserRound} label="Created by">
                  <AuthorChip member={creator} />
                </MetaItem>
              )}
              <MetaItem icon={CalendarPlus} label="Created on">
                {format(new Date(post.created_at), 'd MMM yyyy')}
              </MetaItem>
              {/* One fact per row, each on one line: who, then when. */}
              {updater && post.updated_at !== post.created_at && (
                <MetaItem icon={UserRoundPen} label="Updated by">
                  <AuthorChip member={updater} />
                </MetaItem>
              )}
              {post.updated_at !== post.created_at && (
                <MetaItem icon={History} label="Updated">
                  <span className="truncate" title={format(new Date(post.updated_at), "d MMM yyyy '·' h:mm a")}>
                    {formatDistanceToNow(new Date(post.updated_at), { addSuffix: true })}
                  </span>
                </MetaItem>
              )}
              {submitter && (
                <MetaItem icon={SendHorizonal} label="Submitted by">
                  <AuthorChip member={submitter} />
                </MetaItem>
              )}
            </dl>
          </section>
        </div>
      </aside>
    )}
    </div>
  )
}
