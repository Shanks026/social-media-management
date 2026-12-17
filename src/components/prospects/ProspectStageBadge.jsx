import { useVocabularies } from '@/api/vocabularies'
import { Badge } from '@/components/ui/badge'

/**
 * A Prospect's Stage in the Label and colour of the workspace's
 * prospect_stage Vocabulary (spec #311). An archived Stage still shows its
 * Label; a Key the Vocabulary doesn't know shows as is.
 */
export default function ProspectStageBadge({ stage, size, className }) {
  const { data: vocabularies } = useVocabularies()
  if (!stage) return null
  const value = vocabularies?.find('prospect_stage', stage)

  return (
    <Badge tone={value?.color || 'slate'} dot size={size} className={className}>
      {value?.label ?? (vocabularies ? stage : '')}
    </Badge>
  )
}
