import { Check } from 'lucide-react'
import { useVocabularies } from '@/api/vocabularies'
import { DropdownMenuItem, DropdownMenuLabel } from '@/components/ui/dropdown-menu'
import { toneClasses } from '@/lib/statusTone'
import { cn } from '@/lib/utils'

/**
 * The "Set stage" items of a dropdown menu: the workspace's active Stages in
 * order, each with its colour, the current one ticked.
 */
export function ProspectStageMenuItems({ current, onPick }) {
  const { data: vocabularies } = useVocabularies()
  const stages = vocabularies?.active('prospect_stage') ?? []

  return (
    <>
      <DropdownMenuLabel className="text-[11px] text-muted-foreground font-medium uppercase tracking-wider px-2 py-1">
        Set stage
      </DropdownMenuLabel>
      {stages.map((s) => (
        <DropdownMenuItem key={s.key} onClick={() => onPick(s.key)} className="gap-2.5">
          <span className={cn('size-3 rounded-[3px] shrink-0', toneClasses(s.color || 'slate')?.dot)} />
          <span className="flex-1">{s.label}</span>
          {current === s.key && <Check className="size-3 text-muted-foreground shrink-0" />}
        </DropdownMenuItem>
      ))}
    </>
  )
}
