import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TOOLBAR_CONTROL } from '@/components/ui/toolbar'
import StatusIcon from '@/components/StatusIcon'
import { statusTone, toneClasses } from '@/lib/statusTone'
import { cn } from '@/lib/utils'

/**
 * The status filter in a page toolbar: a Select whose options each carry the
 * status's StatusIcon (or a dot) before the label and the count at the far
 * right. Colours come from `statusTone(entity, key)`, labels from the caller
 * (the entity's domain module), never from here.
 *
 * `statuses` is `[{ key, label, count?, tone? }]`, where `tone` (a colour
 * family) overrides the entity's colour, for workspace-defined values such as
 * Prospect stages; `allLabel` adds a leading
 * "all" option (value `allValue`) with a neutral dot and `allCount`.
 */
export function StatusSelect({
  entity = 'deliverable',
  value,
  onValueChange,
  statuses,
  allLabel,
  allValue = 'ALL',
  allCount,
  className,
}) {
  const options = [
    ...(allLabel ? [{ key: allValue, label: allLabel, count: allCount, all: true }] : []),
    ...statuses,
  ]
  const current = options.find((o) => o.key === value) ?? options[0]

  // A status the entity knows shows its StatusIcon; "all" and workspace-defined
  // values (a `tone`, such as Prospect stages) show a dot.
  const dot = (o) =>
    !o.all && !o.tone && statusTone(entity, o.key).ring ? (
      <StatusIcon entity={entity} status={o.key} />
    ) : (
      <span
        aria-hidden
        className={cn('size-2 shrink-0 rounded-full', o.all ? 'bg-muted-foreground/40' : (o.tone ? toneClasses(o.tone)?.dot : statusTone(entity, o.key).dot))}
      />
    )

  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger aria-label="Status" size="sm" className={cn(TOOLBAR_CONTROL, 'w-[190px]', className)}>
        <SelectValue>
          <span className="flex items-center gap-2">
            {dot(current)}
            <span className="truncate">{current.label}</span>
          </span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.key} value={o.key}>
            <span className="flex w-full min-w-44 items-center gap-2">
              {dot(o)}
              <span className="truncate">{o.label}</span>
              {o.count !== undefined && (
                <span className="ml-auto pl-4 text-xs tabular-nums text-muted-foreground">{o.count}</span>
              )}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
