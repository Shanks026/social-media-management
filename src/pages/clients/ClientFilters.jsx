import { Input } from '@/components/ui/input'
import { Search, X } from 'lucide-react'
import { PageTabs } from '@/components/ui/page-tabs'
import { StatusSelect } from '@/components/StatusSelect'
import { STATUSES, statusLabel } from '@/lib/domain/clientStatus'
import { TOOLBAR_CONTROL } from '@/components/ui/toolbar'
// X kept for SearchBar clear button
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { INDUSTRY_OPTIONS } from '@/lib/industries'
import { cn } from '@/lib/utils'
import { useState, useEffect } from 'react'
import IndustryBadge from './IndustryBadge'

/* ----------------------------------------------------
   1. Search Bar
---------------------------------------------------- */
export const SearchBar = ({ value, onChange }) => {
  const [localValue, setLocalValue] = useState(value)

  useEffect(() => {
    setLocalValue(value)
  }, [value])

  const applySearch = () => onChange(localValue)

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') applySearch()
  }

  const handleClear = () => {
    setLocalValue('')
    onChange('')
  }

  const handleChange = (e) => {
    const next = e.target.value
    setLocalValue(next)
    if (next === '') onChange('')
  }

  return (
    <div className="relative w-full sm:w-60">
      <button
        type="button"
        onClick={applySearch}
        aria-label="Apply search"
        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
      >
        <Search className="size-3.5" />
      </button>

      <Input
        placeholder="Search clients"
        value={localValue}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        className="h-8 pl-8 pr-8 text-[13px] shadow-none md:text-[13px]"
      />

      {localValue && (
        <button
          type="button"
          onClick={handleClear}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  )
}

/* ----------------------------------------------------
   Urgency Filter (Updated Logic & Styling)
---------------------------------------------------- */
export const UrgencyFilter = ({
  activeValue = 'all',
  onSelect,
  counts = {},
}) => {
  // Counts come from an RPC and can be undefined or null; show 0 instead.
  const n = (k) => counts?.[k] ?? 0
  return (
    <PageTabs
      value={activeValue?.toLowerCase() || 'all'}
      onValueChange={onSelect}
      tabs={[
        { value: 'all', label: 'All', count: n('all') },
        { value: 'urgent', label: 'Urgent', count: n('urgent') },
        { value: 'upcoming', label: 'Upcoming', count: n('upcoming') },
        { value: 'idle', label: 'Idle', count: n('idle') },
      ]}
    />
  )
}

/** The same four health states as a toolbar dropdown, for pages whose tabs are already taken by statuses. */
export const UrgencySelect = ({ activeValue = 'all', onSelect, counts = {} }) => {
  const n = (k) => counts?.[k] ?? 0
  return (
    <Select value={activeValue?.toLowerCase() || 'all'} onValueChange={onSelect}>
      <SelectTrigger size="sm" aria-label="Health" className={cn(TOOLBAR_CONTROL, 'w-[130px]')}>
        <SelectValue placeholder="Health" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All health ({n('all')})</SelectItem>
        <SelectItem value="urgent">Urgent ({n('urgent')})</SelectItem>
        <SelectItem value="upcoming">Upcoming ({n('upcoming')})</SelectItem>
        <SelectItem value="idle">Idle ({n('idle')})</SelectItem>
      </SelectContent>
    </Select>
  )
}

/* ----------------------------------------------------
   3. Industry Filter (normalized size)
---------------------------------------------------- */
export const IndustryFilter = ({ value, onValueChange }) => {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger size="sm" className={cn(TOOLBAR_CONTROL, 'w-40')}>
        <SelectValue placeholder="Industry" />
      </SelectTrigger>

      <SelectContent>
        <SelectItem value="all">All Industries</SelectItem>
        {INDUSTRY_OPTIONS.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            <IndustryBadge industryValue={opt.value} colorLabel={false} />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/* ----------------------------------------------------
   4. Tier Filter (normalized size)
---------------------------------------------------- */
export const TierFilter = ({ value, onValueChange }) => {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger size="sm" className={cn(TOOLBAR_CONTROL, 'w-28')}>
        <SelectValue placeholder="Tier" />
      </SelectTrigger>

      <SelectContent>
        <SelectItem value="all">All Tiers</SelectItem>
        <SelectItem value="VIP">VIP</SelectItem>
        <SelectItem value="PRO">PRO</SelectItem>
        <SelectItem value="BASIC">Basic</SelectItem>
        <SelectItem value="INTERNAL">Internal</SelectItem>
      </SelectContent>
    </Select>
  )
}

/* ----------------------------------------------------
   5. Status Filter
---------------------------------------------------- */
export const StatusFilter = ({ value, onValueChange }) => {
  return (
    <StatusSelect
      entity="client"
      value={value}
      onValueChange={onValueChange}
      className="w-40"
      allLabel="All clients"
      allValue="all"
      statuses={STATUSES.map((key) => ({ key, label: statusLabel(key) }))}
    />
  )
}
