import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { useVocabularies } from '@/api/vocabularies'
import { useUpdateProspect } from '@/api/prospects'
import { DropdownMenuItem, DropdownMenuLabel } from '@/components/ui/dropdown-menu'
import { toneClasses } from '@/lib/statusTone'
import { cn } from '@/lib/utils'

/**
 * Moves a Prospect to another Stage and says so. Any active Stage is allowed,
 * backwards and to Won or Lost included (spec #311).
 */
export function useMoveProspectStage(prospect) {
  const { data: vocabularies } = useVocabularies()
  const updateProspect = useUpdateProspect()

  return async function move(stage) {
    if (!prospect || stage === prospect.stage) return
    try {
      await updateProspect.mutateAsync({ id: prospect.id, stage, _prevStage: prospect.stage })
      toast.success(`Moved to ${vocabularies?.label('prospect_stage', stage) ?? stage}`)
    } catch (err) {
      toast.error(err.message || 'Failed to move the Prospect')
    }
  }
}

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
