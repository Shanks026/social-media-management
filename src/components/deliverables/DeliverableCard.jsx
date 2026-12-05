import { PlatformIcon } from '@/components/PlatformIcon'
import { useState, useEffect } from 'react'
import { format, formatDistanceToNow } from 'date-fns'
import {
  Eye,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  ListTodo,
  Image as ImageIcon,
  Edit2,
  Trash2,
  FolderOpen,
  Megaphone,
  Plus,
  Video,
  PencilRuler,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { getUrgencyStatus } from '@/lib/client-helpers'
import { isNeedsAttention } from '@/lib/domain/clientStatus'
import { renderCaption } from '@/components/deliverables/caption'
import { isDocumentUrl, getDocumentExtension, getDocumentPreviewUrl } from '@/lib/media'
import StatusBadge from '@/components/StatusBadge'
import {
  Dialog,
  DialogContent,
} from '@/components/ui/dialog'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { MemberAvatar } from '@/components/MemberAvatar'
import { ClientAvatar } from '@/components/tasks/ClientAvatar'
import { useAuth } from '@/context/AuthContext'
import { usePermissions } from '@/api/usePermissions'
import { DELETABLE_STATUSES, canEditContent, displayStatus } from '@/lib/domain/deliverableStatus'
import { useTeamMembers, useRemovedMembers } from '@/api/team'
import { useDeletePost, useCreateRevision } from '@/api/posts'
import { useTasksForPost } from '@/api/tasks'
import DraftPostForm from '@/pages/posts/DraftPostForm'
import { toast } from 'sonner'
import { AssignCampaignDialog } from '@/components/campaigns/AssignCampaignDialog'
import { useSubscription } from '@/api/useSubscription'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'

const DELIVERABLE_TYPE_LABELS = {
  reel_short_video: 'Reel',
  long_form_video: 'Long-form Video',
  video_editing: 'Video Edit',
  ad_creative: 'Ad Creative',
  motion_graphic: 'Motion Graphic',
  static_graphic: 'Static',
  carousel: 'Carousel',
  story: 'Story',
  photography: 'Photography',
  ugc: 'UGC',
  brand_identity: 'Brand Identity',
  infographic: 'Infographic',
  presentation: 'Deck',
  website_design: 'Website / UI',
  blog_copy: 'Blog / Copy',
  email_campaign: 'Email Campaign',
  podcast: 'Podcast',
  other: 'Other',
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
          <PencilRuler className="size-12 opacity-40" />
          <p className="text-sm opacity-60">Preview not available</p>
          <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs underline opacity-70 hover:opacity-100">Open file</a>
        </div>
      )
    }
    const ext = getDocumentExtension(url)
    return (
      <div className={cn('h-full w-full flex flex-col items-center justify-center gap-1.5 bg-muted/60 p-2', className)}>
        <PencilRuler className="h-7 w-7 text-muted-foreground shrink-0" />
        <p className="text-[10px] font-medium text-muted-foreground uppercase">{ext}</p>
      </div>
    )
  }

  if (isVideo) {
    return (
      <div className={cn('relative bg-black flex items-center justify-center', 'h-full w-full', className)}>
        <video
          src={url}
          className={cn('h-full w-full', isPreview ? 'object-contain' : 'object-cover')}
          muted={!isPreview}
          controls={isPreview}
          autoPlay={isPreview}
          loop={!isPreview}
          playsInline
        />
        {!isPreview && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/20 pointer-events-none">
            <div className="bg-black/40 backdrop-blur-sm p-1.5 rounded-full">
              <Video className="text-white h-4 w-4 fill-white" />
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <img
      src={url}
      alt="Media"
      className={cn('h-full w-full', isPreview ? 'object-contain' : 'object-cover', className)}
    />
  )
}

/**
 * Reusable deliverable (post) card — used on the global Deliverables page,
 * the calendar, and the client Workflow tab. `client` is an optional fallback
 * ({ name, logo_url }) for callers whose `post` doesn't already carry
 * client_name/client_logo (e.g. a client-scoped list that knows its client
 * up front).
 */
export function DeliverableCard({ post, client }) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { isAdmin } = usePermissions()
  const [isPreviewOpen, setIsPreviewOpen] = useState(false)
  const [activeImageIndex, setActiveImageIndex] = useState(0)
  const [postToDelete, setPostToDelete] = useState(null)
  const [editingPost, setEditingPost] = useState(null)
  const [assignCampaignOpen, setAssignCampaignOpen] = useState(false)

  const { data: sub } = useSubscription()
  const { data: members = [] } = useTeamMembers()
  const { data: removedMembers = [] } = useRemovedMembers()
  // post.id is the parent posts.id, which is what task_posts links against.
  const { data: linkedTasks = [] } = useTasksForPost(post.id)

  const createRevisionMutation = useCreateRevision({
    onSuccess: (newVersionId) => {
      toast.success('New version created')
      navigate(`/clients/${post.client_id}/deliverables/${newVersionId}`)
    },
    onError: (err) => {
      toast.error(err.message || 'Failed to create new version')
    },
  })

  const { mutate: handleDeletePost, isPending: isDeletingPost } = useDeletePost({
    onSuccess: () => {
      toast.success('Post deleted successfully')
      setPostToDelete(null)
    },
    onError: (error) => {
      toast.error('Failed to delete post: ' + error.message)
      setPostToDelete(null)
    },
  })

  const handleCardClick = () => {
    navigate(`/clients/${post.client_id}/deliverables/${post.version_id}`)
  }

  const handlePrev = (e) => {
    e?.stopPropagation()
    setActiveImageIndex((prev) => (prev === 0 ? post.media_urls.length - 1 : prev - 1))
  }

  const handleNext = (e) => {
    e?.stopPropagation()
    setActiveImageIndex((prev) => (prev === post.media_urls.length - 1 ? 0 : prev + 1))
  }

  useEffect(() => {
    if (!isPreviewOpen || (post.media_urls?.length ?? 0) <= 1) return
    const onKey = (e) => {
      if (e.key === 'ArrowLeft') handlePrev()
      if (e.key === 'ArrowRight') handleNext()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPreviewOpen, activeImageIndex, post.media_urls?.length])

  const platformsArr = Array.isArray(post.platforms) ? post.platforms : Array.isArray(post.platform) ? post.platform : []
  const displayedPlatforms = platformsArr.slice(0, 3)
  const remainingPlatforms = platformsArr.length - 3

  const clientName = post.client_name || client?.name
  const clientLogo = post.client_logo || client?.logo_url

  // Status mapping
  const postStatus = post.status || 'DRAFT'
  const canEdit = canEditContent(postStatus, { isAdmin })
  const canCreateNewVersion = postStatus === 'NEEDS_REVISION'
  // Delete authorization mirrors the posts RLS DELETE policy: owner/admin can
  // delete in any status; a member only their own deliverable and only before a
  // commitment (DRAFT/SUBMITTED/ARCHIVED). deliverable_creator_id (posts.created_by)
  // is the original creator — falls back to created_by for sources (e.g. the
  // calendar RPC) that only expose one creator field, which is already the original.
  const creatorId = post.deliverable_creator_id ?? post.created_by
  const canDeletePost =
    isAdmin || (creatorId === user?.id && DELETABLE_STATUSES.includes(postStatus))

  // Removed members are checked too, so a deliverable made by someone no
  // longer on the team still says who, flagged _removed for styling.
  const creator =
    members.find((m) => m.member_user_id === post.created_by) ??
    (() => {
      const r = removedMembers.find((m) => m.member_user_id === post.created_by)
      return r ? { ...r, _removed: true } : null
    })()

  // Calculate health
  const isCompleted = ['PUBLISHED', 'ARCHIVED'].includes(postStatus)
  const health = !isCompleted ? getUrgencyStatus(post.target_date) : null

  return (
    <>
      {/* One deliverable per row, Attio and Linear style. One strong thing,
          the title; a small context line above it (client, type); the caption
          below it, muted. Status and date anchor the right edge. A quiet
          footer carries the record's metadata. */}
      <div
        role="link"
        tabIndex={0}
        onClick={handleCardClick}
        onKeyDown={(e) => e.key === 'Enter' && handleCardClick()}
        className="group flex cursor-pointer flex-col overflow-hidden rounded-lg border border-border/80 bg-background transition-colors hover:border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex items-start gap-4 p-4 transition-colors group-hover:bg-muted/20">
          {/* Media */}
          <div
            className="group/media relative aspect-[4/3] w-28 shrink-0 cursor-zoom-in overflow-hidden rounded-md border bg-muted/50"
            onClick={(e) => {
              e.stopPropagation()
              if (post.media_urls?.length) setIsPreviewOpen(true)
            }}
          >
            {post.media_urls?.length ? (
              <>
                <MediaItem url={post.media_urls[0]} className="absolute inset-0 h-full w-full" />
                {post.media_urls.length > 1 && (
                  <span className="absolute right-1 bottom-1 rounded bg-black/60 px-1 py-px text-[10px] font-medium text-white tabular-nums">
                    +{post.media_urls.length - 1}
                  </span>
                )}
                <div className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 transition-opacity group-hover/media:opacity-100">
                  <Eye className="size-4 text-white" />
                </div>
              </>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center text-muted-foreground/40">
                <ImageIcon className="size-5" />
              </div>
            )}
          </div>

          {/* What it is */}
          <div className="min-w-0 flex-1 pt-0.5">
            {post.deliverable_type && DELIVERABLE_TYPE_LABELS[post.deliverable_type] && (
              <p className="mb-1 text-xs text-muted-foreground">{DELIVERABLE_TYPE_LABELS[post.deliverable_type]}</p>
            )}
            <h3 className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-sm leading-6 font-medium text-foreground">
                {post.title || 'Untitled draft'}
              </span>
              <span className="shrink-0 font-mono text-[11px] text-muted-foreground">v{post.version_number || '1'}</span>
            </h3>
            {post.content && (
              <p className="mt-1 line-clamp-2 max-w-3xl text-[13px] leading-relaxed text-muted-foreground">
                {renderCaption(post.content)}
              </p>
            )}
            <div className="mt-2.5">
              <StatusBadge status={displayStatus(post) || 'DRAFT'} />
            </div>
          </div>

          {/* State and timing */}
          <div className="flex shrink-0 flex-col items-end gap-2.5">
            <div className="-mt-1 -mr-1.5 flex items-center" onClick={(e) => e.stopPropagation()}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-muted-foreground opacity-60 transition-opacity group-hover:opacity-100 hover:text-foreground data-[state=open]:opacity-100"
                    aria-label="Deliverable actions"
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem
                    disabled={!canEdit}
                    onClick={(e) => {
                      e.stopPropagation()
                      setEditingPost(post)
                    }}
                  >
                    <Edit2 className="size-3.5" /> Edit
                  </DropdownMenuItem>
                  {canCreateNewVersion && (
                    <DropdownMenuItem
                      disabled={createRevisionMutation.isPending}
                      onClick={(e) => {
                        e.stopPropagation()
                        createRevisionMutation.mutate({ versionId: post.version_id })
                      }}
                    >
                      <Plus className="size-3.5" /> Create new version
                    </DropdownMenuItem>
                  )}
                  {sub?.campaigns && (
                    <DropdownMenuItem
                      onClick={(e) => {
                        e.stopPropagation()
                        setAssignCampaignOpen(true)
                      }}
                    >
                      <FolderOpen className="size-3.5" /> Assign to campaign
                    </DropdownMenuItem>
                  )}
                  {canDeletePost && (
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={(e) => {
                        e.stopPropagation()
                        setPostToDelete(post)
                      }}
                    >
                      <Trash2 className="size-3.5" /> Delete
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <span className="inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap">
              {health && (
                <span className="relative flex size-1.5 shrink-0 items-center justify-center">
                  {health.pulse && (
                    <span className={cn('absolute inline-flex size-full animate-ping rounded-full opacity-75', health.color)} />
                  )}
                  <span className={cn('relative inline-flex size-1.5 rounded-full', health.color)} />
                </span>
              )}
              {health && isNeedsAttention(health.key) && (
                <span className={cn('font-medium', health.color.replace('bg-', 'text-'))}>{health.label}</span>
              )}
              <span className={cn(post.target_date || postStatus === 'PUBLISHED' ? 'text-foreground' : 'text-muted-foreground')}>
                {postStatus === 'PUBLISHED' && (post.published_at || post.updated_at)
                  ? `Published ${format(new Date(post.published_at || post.updated_at), 'd MMM')}`
                  : post.target_date
                    ? format(new Date(post.target_date), "d MMM '·' h:mm a")
                    : 'No date'}
              </span>
            </span>

            {displayedPlatforms.length > 0 && (
              <div className="flex items-center gap-1">
                {displayedPlatforms.map((p, idx) => (
                  <PlatformIcon key={`${p}-${idx}`} platform={p} size={16} />
                ))}
                {remainingPlatforms > 0 && (
                  <span className="text-xs text-muted-foreground">+{remainingPlatforms}</span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer: the record's metadata, quiet */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/60 bg-muted/20 px-4 py-2 text-xs text-muted-foreground">
          {clientName && (
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <ClientAvatar client={{ logo_url: clientLogo, name: clientName }} size="sm" />
              <span className="max-w-48 truncate font-medium text-foreground">{clientName}</span>
            </span>
          )}
          {post.campaign_id && post.campaign_name && (
            <span className="inline-flex min-w-0 items-center gap-1" title={`Campaign: ${post.campaign_name}`}>
              <Megaphone className="size-3.5 shrink-0" />
              <span className="max-w-40 truncate">{post.campaign_name}</span>
            </span>
          )}
          {linkedTasks.length > 0 && (
            <span
              className="inline-flex shrink-0 items-center gap-1 tabular-nums"
              title={linkedTasks.map((t) => t.title || 'Untitled').join(', ')}
            >
              <ListTodo className="size-3.5" />
              {linkedTasks.length} {linkedTasks.length === 1 ? 'task' : 'tasks'}
            </span>
          )}
          {(creator || post.created_at || post.updated_at) && (
            <span className="ml-auto flex items-center gap-3 whitespace-nowrap">
              {creator && (
                <span className={cn('inline-flex min-w-0 items-center gap-1.5', creator._removed && 'opacity-60')}>
                  Created by
                  <MemberAvatar member={creator} size="size-4" className={cn('text-[8px]', creator._removed && 'grayscale')} />
                  <span className="max-w-36 truncate text-foreground">
                    {creator.full_name}
                    {creator._removed && ' (Removed)'}
                  </span>
                </span>
              )}
              {post.created_at && <span>Created {format(new Date(post.created_at), 'd MMM yyyy')}</span>}
              {post.updated_at && post.updated_at !== post.created_at && (
                <span title={format(new Date(post.updated_at), "d MMM yyyy '·' h:mm a")}>
                  Updated {formatDistanceToNow(new Date(post.updated_at), { addSuffix: true })}
                </span>
              )}
            </span>
          )}
        </div>
      </div>

      {/* Edit Post Dialog */}
      <DraftPostForm
        clientId={post.client_id}
        open={!!editingPost}
        onOpenChange={(open) => !open && setEditingPost(null)}
        initialData={
          editingPost
            ? { ...editingPost, platform: editingPost.platform || editingPost.platforms }
            : null
        }
      />

      {/* Media Preview Dialog */}
      <Dialog open={isPreviewOpen} onOpenChange={setIsPreviewOpen}>
        <DialogContent
          className="max-w-[85vw] sm:max-w-[85vw] md:max-w-[85vw] w-[85vw] h-[85vh] p-0 bg-transparent border-none shadow-none focus:outline-none flex items-center justify-center"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="relative flex items-center justify-center rounded-2xl bg-black/95 overflow-hidden shadow-2xl border border-white/10 w-full h-full">
            {post.media_urls?.[activeImageIndex] && (
              <MediaItem
                key={post.media_urls[activeImageIndex]}
                url={post.media_urls[activeImageIndex]}
                isPreview={true}
              />
            )}

            {post.media_urls?.length > 1 && (
              <>
                <div className="absolute inset-0 flex items-center justify-between pointer-events-none px-4 lg:px-12">
                  <button
                    onClick={handlePrev}
                    className="pointer-events-auto p-3 rounded-full bg-black/50 text-white hover:bg-black/70 backdrop-blur-sm transition-all hover:scale-110"
                  >
                    <ChevronLeft className="h-8 w-8" />
                  </button>
                  <button
                    onClick={handleNext}
                    className="pointer-events-auto p-3 rounded-full bg-black/50 text-white hover:bg-black/70 backdrop-blur-sm transition-all hover:scale-110"
                  >
                    <ChevronRight className="h-8 w-8" />
                  </button>
                </div>

                <div className="absolute top-8 right-8 pointer-events-none">
                  <Badge className="bg-black/50 text-white border-white/10 backdrop-blur-md px-4 py-2 text-sm font-mono">
                    {activeImageIndex + 1} / {post.media_urls.length}
                  </Badge>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={!!postToDelete}
        onOpenChange={(open) => !open && !isDeletingPost && setPostToDelete(null)}
      >
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Post</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete{' '}
              <span className="font-semibold text-foreground">
                "{postToDelete?.title || 'Untitled Draft'}"
              </span>
              ? This action cannot be undone and all media will be permanently deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeletingPost}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() =>
                handleDeletePost(
                  postToDelete?.actual_post_id || postToDelete?.post_id || postToDelete?.id,
                )
              }
              disabled={isDeletingPost}
            >
              {isDeletingPost ? 'Deleting...' : 'Delete Post'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AssignCampaignDialog
        open={assignCampaignOpen}
        onOpenChange={setAssignCampaignOpen}
        post={post}
      />
    </>
  )
}

export default DeliverableCard
