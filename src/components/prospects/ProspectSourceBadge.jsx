import { Badge } from '@/components/ui/badge'
import { useVocabularies } from '@/api/vocabularies'
import { cn } from '@/lib/utils'

// A Prospect's source, labelled from the workspace's prospect_source
// Vocabulary (archived values keep their Label; #308).
export function ProspectSourceBadge({ source, className }) {
  const { data: vocabularies } = useVocabularies()
  const label = vocabularies?.label('prospect_source', source) || source
  if (!label) return null
  return (
    <Badge
      variant="outline"
      className={cn(
        'font-medium whitespace-nowrap bg-muted/60 text-muted-foreground border-transparent',
        className
      )}
    >
      {label}
    </Badge>
  )
}
