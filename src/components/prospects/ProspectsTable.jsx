import { ArrowUpRight, Building2, CalendarClock, Megaphone, MapPin, MoreHorizontal, Pencil, Trash2, Workflow } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

import { CustomTable } from '@/components/CustomTable'
import ProspectStageBadge from '@/components/prospects/ProspectStageBadge'
import { ProspectSourceBadge } from '@/components/prospects/ProspectSourceBadge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'

function isOverdue(dateStr) {
  return !!dateStr && new Date(dateStr) < new Date()
}

const stop = (e) => e.stopPropagation()

/**
 * The Prospects list on the shared table (#318): who, where, which Stage, from
 * which source, and when to follow up. A row opens the Prospect; the
 * converted Client link and the row menu don't.
 */
export default function ProspectsTable({ prospects, onDelete, extraColumns = [] }) {
  const navigate = useNavigate()
  const open = (p) => navigate(`/prospects/${p.id}`)

  const columns = [
    {
      header: 'Prospect',
      icon: Building2,
      width: '260px',
      render: (p) => {
        const contact = [p.contact_name, p.email].filter(Boolean).join(' · ')
        return (
          <div className="min-w-0">
            <p className="truncate font-medium text-foreground">{p.business_name}</p>
            {contact && <p className="truncate text-xs text-muted-foreground">{contact}</p>}
          </div>
        )
      },
    },
    {
      header: 'Location',
      icon: MapPin,
      width: '140px',
      render: (p) => (p.location ? <span className="truncate">{p.location}</span> : null),
    },
    {
      header: 'Stage',
      icon: Workflow,
      width: '190px',
      render: (p) => (
        <div className="flex items-center gap-1.5">
          <ProspectStageBadge stage={p.stage} />
          {p.converted_client_id && (
            <button
              type="button"
              onClick={(e) => { stop(e); navigate(`/clients/${p.converted_client_id}/overview`) }}
              className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-green-100 px-1.5 py-0.5 text-[10px] font-medium text-green-700 transition-colors hover:bg-green-200 dark:bg-green-950 dark:text-green-400 dark:hover:bg-green-900"
            >
              Client <ArrowUpRight className="size-2.5" />
            </button>
          )}
        </div>
      ),
    },
    {
      header: 'Source',
      icon: Megaphone,
      width: '140px',
      render: (p) => <ProspectSourceBadge source={p.source} />,
    },
    {
      header: 'Follow-up',
      icon: CalendarClock,
      width: '130px',
      render: (p) => {
        if (!p.next_followup_at) return null
        const overdue = isOverdue(p.next_followup_at)
        return (
          <span className={cn('flex items-center gap-1', overdue ? 'font-medium text-amber-600 dark:text-amber-400' : 'text-foreground')}>
            {overdue && <CalendarClock className="size-3 shrink-0" />}
            {formatDate(p.next_followup_at)}
          </span>
        )
      },
    },
    // Custom field columns (#324) go after the built-in ones, before the menu.
    ...extraColumns,
    {
      header: '',
      width: '48px',
      render: (p) => (
        <div className="flex justify-end" onClick={stop}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Prospect actions"
                className="size-7 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => open(p)}>
                <Pencil className="mr-2 size-4" />
                Edit
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onDelete(p)} className="text-destructive focus:text-destructive">
                <Trash2 className="mr-2 size-4" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ]

  return <CustomTable columns={columns} data={prospects} onRowClick={open} emptyMessage="No prospects match these filters." />
}
