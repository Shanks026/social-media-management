import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Plus,
  Upload,
  FileText,
  LayoutGrid,
  TableProperties,
  Users,
  TrendingUp,
  Trophy,
} from 'lucide-react'
import { toast } from 'sonner'

import { useHeader } from '@/components/misc/header-context'
import { useProspects, useDeleteProspect } from '@/api/prospects'
import { useVocabularies } from '@/api/vocabularies'
import { ANCHOR_LABELS } from '@/lib/domain/vocabularies'
import { countByAnchor, stageFilters } from '@/lib/domain/prospectStages'
import { ProspectCard } from '@/components/prospects/ProspectCard'
import ProspectsTable from '@/components/prospects/ProspectsTable'
import { usePermissions } from '@/api/usePermissions'
import { useSubscription } from '@/api/useSubscription'
import { useCustomFieldColumns } from '@/hooks/useCustomFieldColumns'
import { AddColumnButton } from '@/components/customFields/AddColumnButton'
import { customFieldTableColumns } from '@/components/customFields/customFieldTableColumns'
import { AddProspectDialog } from '@/components/prospects/AddProspectDialog'
import { ImportProspectsDialog } from '@/components/prospects/ImportProspectsDialog'
import EditProspectDialog from '@/components/prospects/EditProspectDialog'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/ui/page-header'
import { StatusSelect } from '@/components/StatusSelect'
import { Toolbar, ToolbarSearch } from '@/components/ui/toolbar'
import { Skeleton } from '@/components/ui/skeleton'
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
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyMedia,
} from '@/components/ui/empty'
import { StatBar, StatCell } from '@/components/ui/stat-bar'
import { cn } from '@/lib/utils'

const VIEW_KEY = 'prospects_view'

// ── Skeletons ─────────────────────────────────────────────────────────────────

function ProspectRowSkeleton() {
  return (
    <div className="grid grid-cols-[1fr_auto_auto_auto_auto_auto] gap-4 px-4 py-3.5 border-b border-border/40 items-center">
      <div className="space-y-1.5">
        <Skeleton className="h-3.5 w-40" />
        <Skeleton className="h-3 w-28" />
      </div>
      <Skeleton className="h-3.5 w-24" />
      <Skeleton className="h-5 w-20 rounded-full" />
      <Skeleton className="h-5 w-16 rounded-full" />
      <Skeleton className="h-3.5 w-20" />
      <Skeleton className="size-7 rounded" />
    </div>
  )
}

function ProspectCardSkeleton() {
  return (
    <div className="rounded-xl border border-border/50 bg-card p-6 flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <Skeleton className="h-5 w-24 rounded-full" />
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>
      <div className="space-y-1.5">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-3.5 w-32" />
      </div>
      <div className="border-t border-dashed border-border pt-4 grid grid-cols-2 gap-x-4 gap-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-1">
            <Skeleton className="h-2.5 w-16" />
            <Skeleton className="h-3.5 w-28" />
          </div>
        ))}
      </div>
      <div className="border-t border-dashed border-border pt-4 flex items-center justify-between">
        <div className="flex items-center gap-1">
          <Skeleton className="size-5 rounded-full" />
          <Skeleton className="size-5 rounded-full -ml-1" />
        </div>
        <Skeleton className="h-3 w-32" />
      </div>
    </div>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function ProspectsPage() {
  const { setHeader } = useHeader()
  useEffect(() => {
    setHeader({ title: 'Prospects', breadcrumbs: [{ label: 'Prospects' }] })
  }, [setHeader])

  const navigate = useNavigate()
  const [activeTab, setActiveTab]               = useState('all')
  const [search, setSearch]                     = useState('')
  const [addOpen, setAddOpen]                   = useState(false)
  const [importOpen, setImportOpen]             = useState(false)
  const [deletingProspect, setDeletingProspect] = useState(null)
  const [editingProspect, setEditingProspect]   = useState(null)

  // View toggle — persisted in localStorage, default 'table'
  const [view, setView] = useState(() => {
    try { return localStorage.getItem(VIEW_KEY) || 'card' } catch { return 'card' }
  })

  function handleViewChange(v) {
    setView(v)
    try { localStorage.setItem(VIEW_KEY, v) } catch { /* ignore */ }
  }

  const { data: prospects = [], isLoading } = useProspects({ search })
  // Custom field columns (#324): each person picks their own; Prospects are
  // Owner/Admin records, so they edit values in the cells.
  const { isAdmin } = usePermissions()
  const { data: sub } = useSubscription()
  const customColumns = useCustomFieldColumns('prospect')
  const canEditCustomFields = isAdmin && !!sub?.custom_fields
  const extraColumns = customFieldTableColumns({
    fields: customColumns.shownFields,
    recordType: 'prospect',
    writable: canEditCustomFields,
  })
  const deleteProspect = useDeleteProspect()
  const { data: vocabularies } = useVocabularies()
  const stageOptions = stageFilters(vocabularies, prospects)
  const byAnchor = countByAnchor(prospects, vocabularies)

  const filtered = prospects.filter((p) => {
    if (activeTab !== 'all' && p.stage !== activeTab) return false
    return true
  })

  const isFiltered = search !== '' || activeTab !== 'all'

  async function handleDelete() {
    if (!deletingProspect) return
    try {
      await deleteProspect.mutateAsync(deletingProspect.id)
      toast.success('Prospect deleted')
    } catch (err) {
      toast.error(err.message || 'Something went wrong')
    } finally {
      setDeletingProspect(null)
    }
  }

  return (
    <div className="min-h-full bg-background">
      <div className="px-6 pt-6 pb-16 space-y-4 max-w-[1400px] mx-auto animate-page-fade-in">

        {/* ── Header ─────────────────────────────────────────────────────── */}
        <PageHeader
          title="Prospects"
          count={isLoading ? 0 : prospects.length}
          subtitle="Track leads and manage your sales pipeline."
        >
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => setImportOpen(true)}
          >
            <Upload className="size-3.5" />
            Import CSV
          </Button>
          <Button
            size="sm"
            className="gap-1.5"
            onClick={() => setAddOpen(true)}
          >
            <Plus className="size-3.5" />
            Add Prospect
          </Button>
        </PageHeader>

        {/* ── Stats ──────────────────────────────────────────────────────── */}
        <StatBar>
          <StatCell
            label="Total"
            value={prospects.length}
            icon={<Users className="h-3 w-3 text-blue-500" />}
            iconBg="bg-blue-100 dark:bg-blue-950"
          />
          <StatCell
            label={ANCHOR_LABELS.open}
            value={byAnchor.open}
            icon={<TrendingUp className="h-3 w-3 text-amber-500" />}
            iconBg="bg-amber-100 dark:bg-amber-950"
          />
          <StatCell
            label={ANCHOR_LABELS.proposal}
            value={byAnchor.proposal}
            icon={<FileText className="h-3 w-3 text-violet-500" />}
            iconBg="bg-violet-100 dark:bg-violet-950"
          />
          <StatCell
            label={ANCHOR_LABELS.won}
            value={byAnchor.won}
            valueClass="text-emerald-600 dark:text-emerald-400"
            icon={<Trophy className="h-3 w-3 text-emerald-500" />}
            iconBg="bg-emerald-100 dark:bg-emerald-950"
          />
        </StatBar>

        {/* ── Toolbar ────────────────────────────────────────────────────── */}
        <Toolbar>
          <ToolbarSearch
            placeholder="Search prospects"
            value={search}
            onChange={setSearch}
          />
          <StatusSelect
            value={activeTab}
            onValueChange={setActiveTab}
            allValue="all"
            allLabel="All stages"
            allCount={prospects.length}
            statuses={stageOptions.map((st) => ({
              key: st.key,
              label: st.is_archived ? `${st.label} (archived)` : st.label,
              tone: st.color || 'slate',
              count: st.count,
            }))}
          />

          {isFiltered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => { setSearch(''); setActiveTab('all') }}
              className="h-8 px-2.5 text-[13px] text-muted-foreground"
            >
              Reset
            </Button>
          )}

          {/* View toggle, and Custom field columns in table view */}
          <div className="ml-auto flex items-center gap-2">
          {view === 'table' && (
            <AddColumnButton recordType="prospect" columns={customColumns} canDefine={canEditCustomFields} defineLocked={isAdmin && !canEditCustomFields} />
          )}
          <div className="flex items-center border rounded-md overflow-hidden bg-background">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => handleViewChange('card')}
              className={cn('h-8 w-8 rounded-none', view === 'card' && 'bg-muted')}
              title="Card view"
            >
              <LayoutGrid className="size-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => handleViewChange('table')}
              className={cn('h-8 w-8 rounded-none', view === 'table' && 'bg-muted')}
              title="Table view"
            >
              <TableProperties className="size-3.5" />
            </Button>
          </div>
          </div>
        </Toolbar>

        {/* ── Content ────────────────────────────────────────────────────── */}
        {isLoading ? (
          view === 'card' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <ProspectCardSkeleton key={i} />
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-border/50 overflow-hidden bg-card">
              {Array.from({ length: 6 }).map((_, i) => (
                <ProspectRowSkeleton key={i} />
              ))}
            </div>
          )
        ) : filtered.length === 0 ? (
          <Empty>
            <EmptyContent>
              <EmptyMedia>🎯</EmptyMedia>
              <EmptyHeader>
                <EmptyTitle>
                  {isFiltered ? 'No Prospects Found' : 'No Prospects Yet'}
                </EmptyTitle>
                <EmptyDescription>
                  {isFiltered
                    ? 'No prospects match your current filters.'
                    : 'Import a CSV from Apollo, Apify, or Google Maps, or add your first prospect manually.'}
                </EmptyDescription>
              </EmptyHeader>
              {!isFiltered && (
                <div className="flex items-center gap-3 mt-2">
                  <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                  <Upload className="size-4" />
                    Import CSV
                  </Button>
                  <Button size="sm" onClick={() => setAddOpen(true)}>
                  <Plus className="size-4" />
                    Add Manually
                  </Button>
                </div>
              )}
            </EmptyContent>
          </Empty>
        ) : view === 'card' ? (

          /* ── Card grid ─────────────────────────────────────────────── */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 gap-4 animate-in fade-in duration-300">
            {filtered.map((prospect) => (
              <ProspectCard
                key={prospect.id}
                prospect={prospect}
                onClick={() => navigate(`/prospects/${prospect.id}`)}
                onEdit={(p) => setEditingProspect(p)}
                onDelete={(p) => setDeletingProspect(p)}
              />
            ))}
          </div>

        ) : (

          /* ── Table view ────────────────────────────────────────────── */
          <ProspectsTable prospects={filtered} onDelete={setDeletingProspect} extraColumns={extraColumns} />
        )}
      </div>

      {/* ── Dialogs ──────────────────────────────────────────────────────────── */}
      <AddProspectDialog open={addOpen} onOpenChange={setAddOpen} />

      <ImportProspectsDialog open={importOpen} onOpenChange={setImportOpen} />

      {editingProspect && (
        <EditProspectDialog
          prospect={editingProspect}
          open={!!editingProspect}
          onOpenChange={(v) => !v && setEditingProspect(null)}
        />
      )}

      <AlertDialog
        open={!!deletingProspect}
        onOpenChange={(v) => !v && setDeletingProspect(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Prospect?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete{' '}
              <strong>{deletingProspect?.business_name}</strong>. This action cannot be undone.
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
