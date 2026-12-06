import { Badge } from '@/components/ui/badge'
import { useVocabularies } from '@/api/vocabularies'

/**
 * A document's category (a document_category Key, #305) shown by its Label
 * from the workspace's Vocabulary, archived values included, in the value's
 * colour when it has one.
 */
export default function DocumentCategoryBadge({ category, className }) {
  const { data: vocabularies } = useVocabularies()
  const value = vocabularies?.find('document_category', category)
  const label = vocabularies ? vocabularies.label('document_category', category) : ''

  return (
    <Badge size="sm" tone={value?.color ?? undefined} className={className}>
      {label}
    </Badge>
  )
}
