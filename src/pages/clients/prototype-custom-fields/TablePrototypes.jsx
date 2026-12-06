// PROTOTYPE (throwaway, branch prototype/custom-fields): Custom field columns
// on the three list tables, switched by ?variant=A|B.
import { useNavigate } from 'react-router-dom'
import { Building2, CalendarClock, Megaphone, Workflow } from 'lucide-react'

import { CustomTable } from '@/components/CustomTable'
import PrototypeSwitcher, { useVariant } from '@/components/misc/PrototypeSwitcher'
import { ProspectSourceBadge } from '@/components/prospects/ProspectSourceBadge'
import ProspectStageBadge from '@/components/prospects/ProspectStageBadge'
import { formatDate } from '@/lib/format'
import { ProtoStatePanel } from './ClientFieldsVariants'
import { TABLE_VARIANTS, useCustomFieldColumns } from './CustomFieldsShared'

export function useTableVariant() {
  return useVariant(TABLE_VARIANTS.map((v) => v.key))
}

/** Switcher and state panel, shown while a list table is on screen. */
export function TablePrototypeChrome() {
  return (
    <>
      <PrototypeSwitcher variants={TABLE_VARIANTS} />
      <ProtoStatePanel />
    </>
  )
}

/** Prospects table on the shared CustomTable, plus Custom field columns. */
export function ProspectsTablePrototype({ prospects }) {
  const navigate = useNavigate()
  const variant = useTableVariant()
  const extra = useCustomFieldColumns('prospect', variant)
  const columns = [
    {
      header: 'Prospect',
      icon: Building2,
      width: '240px',
      render: (p) => (
        <div className="min-w-0">
          <p className="truncate font-medium">{p.business_name}</p>
        </div>
      ),
    },
    { header: 'Stage', icon: Workflow, width: '150px', render: (p) => <ProspectStageBadge stage={p.stage} /> },
    { header: 'Source', icon: Megaphone, width: '120px', render: (p) => <ProspectSourceBadge source={p.source} /> },
    { header: 'Follow-up', icon: CalendarClock, width: '120px', render: (p) => (p.next_followup_at ? formatDate(p.next_followup_at) : null) },
    ...extra,
  ]
  return (
    <>
      <CustomTable columns={columns} data={prospects} onRowClick={(p) => navigate(`/prospects/${p.id}`)} />
      <TablePrototypeChrome />
    </>
  )
}
