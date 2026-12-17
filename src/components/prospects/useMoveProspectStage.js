import { toast } from 'sonner'
import { useVocabularies } from '@/api/vocabularies'
import { useUpdateProspect } from '@/api/prospects'

/**
 * Moves a Prospect to another Stage and says so. Any active Stage is allowed,
 * backwards and to Won or Lost included (spec #311); the database records the
 * move in the Prospect's history (#314).
 */
export function useMoveProspectStage(prospect) {
  const { data: vocabularies } = useVocabularies()
  const updateProspect = useUpdateProspect()

  return async function move(stage) {
    if (!prospect || stage === prospect.stage) return
    try {
      await updateProspect.mutateAsync({ id: prospect.id, stage })
      toast.success(`Moved to ${vocabularies?.label('prospect_stage', stage) ?? stage}`)
    } catch (err) {
      toast.error(err.message || 'Failed to move the Prospect')
    }
  }
}
