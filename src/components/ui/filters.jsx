import { useState } from 'react'
import { ListFilter, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TOOLBAR_CONTROL } from '@/components/ui/toolbar'
import { cn } from '@/lib/utils'

/**
 * Progressive disclosure for a page's secondary filters (ADR-free UI pattern):
 * the toolbar shows search, the one primary filter (usually status) and a
 * single "Filter" button. The button opens a popover holding the rest, and
 * every filter that is on shows as a removable chip beside it, so the toolbar
 * stays quiet until someone filters.
 *
 * Each filter is one of:
 *   { id, label, type: 'select', value, onChange, options: [{ value, label, icon? }], allValue = 'all' }
 *   { id, label, type: 'toggle', value: boolean, onChange }
 *   { id, label, type: 'custom', active, chip (string), onClear, render() }   // e.g. a date range
 * Hide a filter by leaving it out of the array.
 */
function isActive(f) {
  if (f.type === 'toggle') return !!f.value
  if (f.type === 'custom') return !!f.active
  return f.value !== undefined && f.value !== (f.allValue ?? 'all')
}

function chipText(f) {
  if (f.type === 'toggle') return f.label
  if (f.type === 'custom') return f.chip
  const opt = f.options.find((o) => o.value === f.value)
  return `${f.label}: ${opt?.label ?? f.value}`
}

function clear(f) {
  if (f.type === 'toggle') f.onChange(false)
  else if (f.type === 'custom') f.onClear()
  else f.onChange(f.allValue ?? 'all')
}

export function Filters({ filters, className }) {
  const [open, setOpen] = useState(false)
  const active = filters.filter(isActive)

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className={cn(TOOLBAR_CONTROL, 'gap-1.5', className)}>
            <ListFilter className="size-3.5" />
            Filter
            {active.length > 0 && (
              <span className="rounded-sm bg-muted px-1 text-[11px] tabular-nums text-muted-foreground">
                {active.length}
              </span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="max-h-[var(--radix-popover-content-available-height)] w-auto min-w-72 space-y-3 overflow-y-auto p-3">
          {filters.map((f) => (
            <div key={f.id} className="space-y-1.5">
              {f.type === 'toggle' ? (
                <button
                  type="button"
                  onClick={() => f.onChange(!f.value)}
                  className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-[13px] hover:bg-muted/60"
                >
                  <span>{f.label}</span>
                  <span
                    className={cn(
                      'h-4 w-7 rounded-full p-0.5 transition-colors',
                      f.value ? 'bg-foreground' : 'bg-muted-foreground/30',
                    )}
                  >
                    <span
                      className={cn(
                        'block size-3 rounded-full bg-background transition-transform',
                        f.value && 'translate-x-3',
                      )}
                    />
                  </span>
                </button>
              ) : (
                <>
                  <p className="px-0.5 text-xs font-medium text-muted-foreground">{f.label}</p>
                  {f.type === 'custom' ? (
                    f.render()
                  ) : (
                    <Select value={f.value} onValueChange={f.onChange}>
                      <SelectTrigger size="sm" className={cn(TOOLBAR_CONTROL, 'w-full')} aria-label={f.label}>
                        <SelectValue placeholder={f.label} />
                      </SelectTrigger>
                      <SelectContent>
                        {f.options.map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            <span className="flex items-center gap-2">
                              {o.icon}
                              <span className="truncate">{o.label}</span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </>
              )}
            </div>
          ))}
          {active.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-full text-xs text-muted-foreground"
              onClick={() => active.forEach(clear)}
            >
              Clear all filters
            </Button>
          )}
        </PopoverContent>
      </Popover>

      {active.map((f) => (
        <span
          key={f.id}
          className="inline-flex h-7 items-center gap-1 rounded-md border bg-muted/40 pl-2 pr-1 text-xs text-foreground"
        >
          <span className="max-w-40 truncate">{chipText(f)}</span>
          <button
            type="button"
            onClick={() => clear(f)}
            aria-label={`Remove ${f.label} filter`}
            className="rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
    </>
  )
}
