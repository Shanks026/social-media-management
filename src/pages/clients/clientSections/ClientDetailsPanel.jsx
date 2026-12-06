import { Building2, Globe, Mail, Tag, UserRound } from 'lucide-react'

import { useCustomFields } from '@/api/customFields'
import { usePermissions } from '@/api/usePermissions'
import { useSubscription } from '@/api/useSubscription'
import { useVocabularyLabel } from '@/api/vocabularies'
import TierBadge from '@/components/TierBadge'
import { AttributeRow, CustomFieldsList } from '@/components/customFields/CustomFieldsList'
import { activeFields } from '@/lib/domain/customFields'

const ICON = 'size-3.5 shrink-0'

/**
 * A Client's Details panel beside its Overview (spec #317): its built-in
 * attributes, then its active Custom fields in order. Client writes are
 * Owner/Admin, so they edit values in place on a Plan with Custom fields;
 * everyone else reads them.
 */
export default function ClientDetailsPanel({ client }) {
  const { isAdmin } = usePermissions()
  const { data: sub } = useSubscription()
  const industryLabel = useVocabularyLabel('industry')
  const { data: fields = [] } = useCustomFields('client')
  const canWrite = isAdmin && !!sub?.custom_fields

  const website = client.website ? (
    <a href={client.website} target="_blank" rel="noreferrer" className="truncate underline decoration-muted-foreground/50 underline-offset-2">
      {client.website.replace(/^https?:\/\//, '')}
    </a>
  ) : null

  return (
    <aside className="rounded-lg border border-border bg-card px-4 py-3">
      <h2 className="mb-1 flex h-7 items-center text-[13px] font-medium text-foreground">Details</h2>
      <dl>
        {!client.is_internal && (
          <AttributeRow label="Industry" icon={<Building2 className={ICON} />}>
            {client.industry ? industryLabel(client.industry) : null}
          </AttributeRow>
        )}
        {!client.is_internal && client.tier && client.tier !== 'basic' && (
          <AttributeRow label="Tier" icon={<Tag className={ICON} />}>
            <TierBadge tier={client.tier} className="ms-0" />
          </AttributeRow>
        )}
        <AttributeRow label="Contact" icon={<UserRound className={ICON} />}>
          {client.contact_name ? <span className="truncate">{client.contact_name}</span> : null}
        </AttributeRow>
        <AttributeRow label="Email" icon={<Mail className={ICON} />}>
          {client.email ? <span className="truncate">{client.email}</span> : null}
        </AttributeRow>
        <AttributeRow label="Website" icon={<Globe className={ICON} />}>
          {website}
        </AttributeRow>
      </dl>

      {(fields.length > 0 || canWrite) && (
        <div className="mt-2 border-t border-border pt-2">
          <CustomFieldsList
            recordType="client"
            recordId={client.id}
            fields={activeFields(fields)}
            values={client.custom_fields}
            writable={canWrite}
            canDefine={canWrite}
          />
        </div>
      )}
    </aside>
  )
}
