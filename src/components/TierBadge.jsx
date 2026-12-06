import { useVocabularies } from '@/api/vocabularies'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

// The Client's tier as a small label badge beside its name, in the Label and
// colour of the workspace's client_tier Vocabulary (#307). An archived tier
// still shows its Label; a Key the Vocabulary doesn't know shows as is. Basic,
// the System default every new Client gets, shows nothing, as before.
const TierBadge = ({ tier, className }) => {
  const { data: vocabularies } = useVocabularies()
  if (!tier || tier === 'basic' || !vocabularies) return null
  const value = vocabularies?.find('client_tier', tier)

  return (
    <Badge size="sm" tone={value?.color || 'slate'} className={cn('ms-1.5 rounded-[5px]', className)}>
      {value?.label ?? tier}
    </Badge>
  )
}

export default TierBadge
