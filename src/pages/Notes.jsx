import { useState, useMemo, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Settings2 } from 'lucide-react'
import { toast } from 'sonner'

import { cn } from '@/lib/utils'
import { PageHeader } from '@/components/ui/page-header'
import { Filters } from '@/components/ui/filters'
import { Toolbar, ToolbarSearch, TOOLBAR_CONTROL } from '@/components/ui/toolbar'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyMedia,
} from '@/components/ui/empty'

import { useHeader } from '@/components/misc/header-context'
import { useAuth } from '@/context/AuthContext'
import { useClients } from '@/api/clients'
import {
  useAgencyNotes,
  useCreateNote,
  useDeleteNote,
} from '@/api/agencyNotes'
import { useNoteTags } from '@/api/noteTags'
import { getTagColor } from '@/lib/noteTags'
import AgencyNoteCard from '@/components/notes/AgencyNoteCard'
import ManageTagsDialog from '@/components/notes/ManageTagsDialog'

export default function Notes() {
  const { setHeader } = useHeader()
  const navigate = useNavigate()
  const { user } = useAuth()

  const [clientFilter, setClientFilter] = useState('all')
  const [visibilityFilter, setVisibilityFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [selectedTagIds, setSelectedTagIds] = useState([])
  const [manageOpen, setManageOpen] = useState(false)

  useEffect(() => {
    setHeader({
      title: 'Notes',
      breadcrumbs: [
        { label: 'Operations', href: '/operations' },
        { label: 'Notes', href: '/operations/notes' },
      ],
    })
  }, [setHeader])

  const { data: clientsData, isLoading: isLoadingClients } = useClients()
  const { data: notes, isLoading: isLoadingNotes, error } = useAgencyNotes()
  const { data: allTags } = useNoteTags()

  // Note count per tag, computed from the full (unfiltered) list — drives the
  // "N notes" labels and the delete confirmation in Manage tags.
  const noteCounts = useMemo(() => {
    const counts = {}
    for (const n of notes ?? []) {
      for (const t of n.tags ?? []) counts[t.id] = (counts[t.id] ?? 0) + 1
    }
    return counts
  }, [notes])

  function toggleTagFilter(tagId) {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId],
    )
  }

  // Drop any selected tag ids that no longer exist (e.g. deleted in Manage tags)
  // so the filter never wedges on a phantom tag. Guarded set-during-render —
  // the condition becomes false on the next pass.
  if (allTags && selectedTagIds.some((id) => !allTags.some((t) => t.id === id))) {
    setSelectedTagIds((prev) => prev.filter((id) => allTags.some((t) => t.id === id)))
  }

  const allClients = useMemo(() => {
    if (!clientsData) return []
    return [
      ...(clientsData.internalAccount ? [clientsData.internalAccount] : []),
      ...clientsData.realClients,
    ]
  }, [clientsData])

  const clientMap = useMemo(
    () => Object.fromEntries(allClients.map((c) => [c.id, c])),
    [allClients],
  )

  const filteredNotes = useMemo(() => {
    if (!notes) return []
    let result = notes

    if (clientFilter === 'none') result = result.filter((n) => !n.client_id)
    else if (clientFilter !== 'all') result = result.filter((n) => n.client_id === clientFilter)

    if (visibilityFilter === 'shared_with_me') {
      result = result.filter((n) => n.visibility === 'shared' && n.created_by !== user?.id)
    } else if (visibilityFilter !== 'all') {
      result = result.filter((n) => n.visibility === visibilityFilter)
    }

    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter(
        (n) =>
          n.title?.toLowerCase().includes(q) || n.body?.toLowerCase().includes(q),
      )
    }

    // Tag filter: a note matches if it carries ANY of the selected tags (OR),
    // composed AND-wise with the search and client filters above.
    if (selectedTagIds.length) {
      result = result.filter((n) => {
        const ids = (n.tags ?? []).map((t) => t.id)
        return selectedTagIds.some((id) => ids.includes(id))
      })
    }

    return result
  }, [notes, clientFilter, visibilityFilter, search, selectedTagIds, user?.id])

  const createMutation = useCreateNote({
    onSuccess: (data) => {
      navigate(`/operations/notes/${data.id}`)
    },
    onError: (err) => toast.error(err.message || 'Failed to create note'),
  })

  const deleteMutation = useDeleteNote({
    onSuccess: () => {
      toast.success('Note deleted')
    },
    onError: (err) => toast.error(err.message || 'Failed to delete note'),
  })

  function handleNewNote() {
    createMutation.mutate({ title: '', body: '' })
  }

  function handleOpen(note) {
    navigate(`/operations/notes/${note.id}`)
  }

  function handleDelete(noteId) {
    deleteMutation.mutate(noteId)
  }

  const isLoading = isLoadingNotes || isLoadingClients
  const noFilters =
    clientFilter === 'all' && visibilityFilter === 'all' && !search && selectedTagIds.length === 0
  const onlyPrivateFilterActive =
    visibilityFilter === 'private' && clientFilter === 'all' && !search && selectedTagIds.length === 0
  const onlySharedWithMeFilterActive =
    visibilityFilter === 'shared_with_me' && clientFilter === 'all' && !search && selectedTagIds.length === 0

  const visibilityOptions = [
    { value: 'all', label: 'All visibility', count: (notes ?? []).length },
    { value: 'private', label: 'Private', count: (notes ?? []).filter((n) => n.visibility === 'private').length },
    { value: 'shared', label: 'Shared', count: (notes ?? []).filter((n) => n.visibility === 'shared').length },
    {
      value: 'shared_with_me',
      label: 'Shared with me',
      count: (notes ?? []).filter((n) => n.visibility === 'shared' && n.created_by !== user?.id).length,
    },
    { value: 'workspace', label: 'Workspace', count: (notes ?? []).filter((n) => n.visibility === 'workspace').length },
  ]

  // Secondary filters live behind the Filter button.
  const filterDefs = [
    {
      id: 'client',
      label: 'Client',
      type: 'select',
      value: clientFilter,
      onChange: setClientFilter,
      options: [
        { value: 'all', label: 'All notes' },
        { value: 'none', label: 'Agency-wide' },
        ...allClients.map((c) => ({ value: c.id, label: c.name })),
      ],
    },
    allTags?.length > 0 && {
      id: 'tags',
      label: 'Tags',
      type: 'custom',
      active: selectedTagIds.length > 0,
      chip:
        selectedTagIds.length === 1
          ? `Tag: ${allTags.find((t) => t.id === selectedTagIds[0])?.name ?? '1 selected'}`
          : `Tags: ${selectedTagIds.length}`,
      onClear: () => setSelectedTagIds([]),
      render: () => (
        <div className="max-h-56 overflow-y-auto">
          {allTags.map((tag) => {
            const selected = selectedTagIds.includes(tag.id)
            const dot = getTagColor(tag.color).dot
            return (
              <button
                key={tag.id}
                type="button"
                onClick={() => toggleTagFilter(tag.id)}
                className="flex w-full items-center gap-2.5 rounded-sm px-2 py-1.5 text-[13px] hover:bg-accent"
              >
                <Checkbox checked={selected} className="pointer-events-none" />
                <span className={cn('size-2.5 shrink-0 rounded-full', dot)} />
                <span className="truncate">{tag.name}</span>
              </button>
            )
          })}
        </div>
      ),
    },
  ].filter(Boolean)

  return (
    <div className="px-6 pt-6 pb-16 space-y-4 max-w-[1400px] mx-auto animate-in fade-in duration-500">
      <PageHeader
        title="Notes"
        count={filteredNotes.length}
        subtitle="Freeform notes for your agency: SOPs, briefs, client context"
      >
        <Button size="sm" onClick={handleNewNote} disabled={createMutation.isPending}>
          <Plus className="size-3.5" />
          New Note
        </Button>
      </PageHeader>

      <Toolbar>
        <ToolbarSearch value={search} onChange={setSearch} placeholder="Search notes" />

        <Select value={visibilityFilter} onValueChange={setVisibilityFilter}>
          <SelectTrigger size="sm" aria-label="Visibility" className={cn(TOOLBAR_CONTROL, 'w-[190px]')}>
            <SelectValue placeholder="All visibility" />
          </SelectTrigger>
          <SelectContent>
            {visibilityOptions.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
                <span className="ml-1.5 tabular-nums text-muted-foreground">{o.count}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Filters filters={filterDefs} />

        {allTags?.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            className={cn(TOOLBAR_CONTROL, 'gap-1.5 font-normal ml-auto')}
            onClick={() => setManageOpen(true)}
          >
            <Settings2 className="size-3.5" />
            Manage tags
          </Button>
        )}
      </Toolbar>

      {/* ── Body ─────────────────────────── */}
      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-44 rounded-lg" />
          ))}
        </div>
      ) : error ? (
        <p className="text-destructive text-sm">{error.message || 'Failed to load notes'}</p>
      ) : filteredNotes.length === 0 ? (
        <Empty>
          <EmptyMedia>
            <span className="text-5xl">📝</span>
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle className="font-bold text-xl">
              {noFilters ? 'No notes yet' : 'No notes match'}
            </EmptyTitle>
            <EmptyDescription>
              {noFilters
                ? 'Create your first note to capture ideas, SOPs, or client context.'
                : onlyPrivateFilterActive
                  ? 'No private notes yet — mark a note Private to keep it to yourself.'
                  : onlySharedWithMeFilterActive
                    ? 'Nothing has been shared with you yet.'
                    : selectedTagIds.length > 0
                      ? 'No notes match these tags. Try adjusting your tags, search, or filter.'
                      : 'Try adjusting your search or filter.'}
            </EmptyDescription>
          </EmptyHeader>
          {noFilters && (
            <EmptyContent>
              <Button onClick={handleNewNote} disabled={createMutation.isPending}>
                <Plus className="size-4 mr-2" />
                New Note
              </Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredNotes.map((note) => (
            <AgencyNoteCard
              key={note.id}
              note={note}
              clientMap={clientMap}
              onOpen={handleOpen}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}

      <ManageTagsDialog
        open={manageOpen}
        onOpenChange={setManageOpen}
        tags={allTags ?? []}
        noteCounts={noteCounts}
      />
    </div>
  )
}
