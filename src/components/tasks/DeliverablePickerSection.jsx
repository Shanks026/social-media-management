import { useMemo, useState } from 'react'
import { Image as ImageIcon, Play, Search, Plus, X, Check } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription } from '@/components/ui/empty'
import { PlatformStack } from '@/components/PlatformIcon'
import { ClientLogo } from '@/components/ClientLogo'
import StatusBadge from '@/components/StatusBadge'
import { cn } from '@/lib/utils'

const ALL = '__all__'

function Thumb({ post, className }) {
  const mediaUrl = post.media_urls?.[0]
  if (!mediaUrl) {
    return (
      <div className={cn('flex shrink-0 items-center justify-center rounded-md border bg-muted', className)}>
        <ImageIcon className="size-3.5 text-muted-foreground/50" />
      </div>
    )
  }
  return (
    <div className={cn('relative shrink-0 overflow-hidden rounded-md border bg-muted', className)}>
      {mediaUrl.match(/\.(mp4|mov|webm)$/i) ? (
        <div className="absolute inset-0 flex items-center justify-center bg-black/90">
          <Play className="size-3 fill-current text-white" />
        </div>
      ) : (
        <img src={mediaUrl} alt="" className="size-full object-cover" />
      )}
    </div>
  )
}

const clientOf = (post) => ({ name: post.is_internal ? 'Internal' : post.client_name, logo_url: post.client_logo })

/**
 * Linking deliverables to a Task, in two parts that TaskDialog lays out side
 * by side. `DeliverablePickerSection` sits in the form: the linked ones as
 * compact rows, "Link deliverables" (onOpenPicker) and "Clear all".
 * `DeliverablePickerPane` is the second pane the dialog widens to show,
 * with search, a client filter (when the Task has no client, so the list
 * spans clients) and full rows.
 *
 * selectedPosts: the currently linked post objects.
 * onToggle(post): add or remove one. onClear(): remove all.
 */
export function DeliverablePickerSection({ selectedPosts = [], onToggle, onClear, disabled, onOpenPicker, pickerOpen = false }) {
  const count = selectedPosts.length

  return (
    <div className="w-full space-y-1">
      {count > 0 && (
        <ul className="divide-y rounded-lg border">
          {selectedPosts.map((post) => (
            <li key={post.id} className="flex items-center gap-2.5 px-2.5 py-2">
              <Thumb post={post} className="size-7" />
              <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">{post.title || 'Untitled'}</span>
              <StatusBadge status={post.status} size="sm" />
              <button
                type="button"
                onClick={() => onToggle(post)}
                className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label={`Unlink ${post.title || 'deliverable'}`}
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={onOpenPicker}
          aria-expanded={pickerOpen}
          className={cn(
            '-ml-2 flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground disabled:pointer-events-none disabled:opacity-50',
            pickerOpen && 'bg-muted/70 text-foreground',
          )}
        >
          <Plus className="size-3.5" />
          {count ? 'Link more' : 'Link deliverables'}
        </button>
        {count > 0 && (
          <button
            type="button"
            onClick={onClear}
            aria-label="Clear all deliverables"
            className="h-8 rounded-md px-2 text-[13px] text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
          >
            Clear all
          </button>
        )}
      </div>

    </div>
  )
}

/** The dialog's second pane: choose deliverables. */
export function DeliverablePickerPane({ posts, selectedPosts = [], onToggle, onClear, onClose, showClient = false }) {
  const [search, setSearch] = useState('')
  const [clientFilter, setClientFilter] = useState(ALL)

  const selectedIds = new Set(selectedPosts.map((p) => p.id))
  const count = selectedPosts.length

  const clients = useMemo(() => {
    const byName = new Map()
    posts.forEach((p) => p.client_name && byName.set(p.client_name, clientOf(p)))
    return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [posts])

  const filtered = posts.filter(
    (p) =>
      (p.title || '').toLowerCase().includes(search.trim().toLowerCase()) &&
      (clientFilter === ALL || clientOf(p).name === clientFilter),
  )

  return (
    <div className="flex min-h-0 w-full flex-col border-t sm:w-[460px] sm:shrink-0 sm:border-t-0 sm:border-l motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-right-4 motion-safe:duration-200">
      <div className="border-b py-4 pr-12 pl-5">
        <h3 className="text-base font-semibold text-foreground">Link deliverables</h3>
        <p className="text-[13px] text-muted-foreground">Pick the work this task covers.</p>
      </div>

        <div className="flex items-center gap-2 border-b px-5 py-3">
          <div className="relative flex-1">
            <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              placeholder="Search deliverables"
              className="h-8 pl-8 text-[13px]"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {showClient && clients.length > 1 && (
            <Select value={clientFilter} onValueChange={setClientFilter}>
              <SelectTrigger size="sm" className="h-8 w-40 text-[13px]" aria-label="Client">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All clients</SelectItem>
                {clients.map((c) => (
                  <SelectItem key={c.name} value={c.name}>
                    <span className="flex items-center gap-2">
                      <ClientLogo client={c} size="size-4" />
                      <span className="truncate">{c.name}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {filtered.length === 0 ? (
            <Empty size="sm">
              <EmptyMedia>{posts.length === 0 ? '📦' : '🔍'}</EmptyMedia>
              <EmptyHeader>
                <EmptyTitle>{posts.length === 0 ? 'No deliverables to link' : 'No matches'}</EmptyTitle>
                <EmptyDescription>
                  {posts.length === 0
                    ? 'This client has no deliverables yet.'
                    : 'Try another search or client.'}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="py-1">
              {filtered.map((post) => {
                const isSelected = selectedIds.has(post.id)
                return (
                  <li key={post.id} className="px-2">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={isSelected}
                      onClick={() => onToggle(post)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        isSelected ? 'bg-muted' : 'hover:bg-muted/60',
                      )}
                    >
                      <span
                        className={cn(
                          'flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors',
                          isSelected ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background',
                        )}
                      >
                        {isSelected && <Check className="size-3" />}
                      </span>

                      <Thumb post={post} className="size-10" />

                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-foreground">
                          {post.title || 'Untitled'}
                        </span>
                        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                          {showClient && post.client_name && (
                            <>
                              <ClientLogo client={clientOf(post)} size="size-3" />
                              <span className="truncate">{clientOf(post).name}</span>
                              {post.target_date && <span aria-hidden>·</span>}
                            </>
                          )}
                          {post.target_date && (
                            <span className="shrink-0">{format(parseISO(post.target_date), 'd MMM yyyy')}</span>
                          )}
                        </span>
                      </span>

                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <StatusBadge status={post.status} size="sm" />
                        {post.platforms?.length > 0 && (
                          <PlatformStack platforms={post.platforms} size={14} max={3} />
                        )}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between border-t px-5 py-3">
          <span className="text-[13px] text-muted-foreground">
            {count ? `${count} selected` : 'None selected'}
          </span>
          <div className="flex items-center gap-2">
            {count > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={onClear}>
                Clear
              </Button>
            )}
            <Button type="button" size="sm" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
    </div>
  )
}
