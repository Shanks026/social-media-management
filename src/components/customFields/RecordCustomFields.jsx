import { useCustomFields } from '@/api/customFields'
import { usePermissions } from '@/api/usePermissions'
import { useSubscription } from '@/api/useSubscription'
import { activeFields } from '@/lib/domain/customFields'
import { CustomFieldsList } from './CustomFieldsList'

/**
 * A record's Custom fields as attribute rows (spec #317). `canEditRecord` is
 * the record's own write rule (Client and Prospect: Owner/Admin; Deliverable:
 * any workspace user); values are editable when it holds and the Plan has
 * Custom fields. Owners and Admins on that Plan also get "+ Add field".
 * Renders nothing when there is nothing to show or add.
 */
export function RecordCustomFields({ recordType, recordId, values, canEditRecord, labelWidth, className }) {
  const { isAdmin } = usePermissions()
  const { data: sub } = useSubscription()
  const { data: fields = [] } = useCustomFields(recordType)
  const hasPlan = !!sub?.custom_fields
  const shown = activeFields(fields)
  const canDefine = isAdmin && hasPlan

  if (shown.length === 0 && !canDefine) return null

  return (
    <div className={className}>
      <CustomFieldsList
        recordType={recordType}
        recordId={recordId}
        fields={shown}
        values={values}
        writable={!!canEditRecord && hasPlan}
        canDefine={canDefine}
        labelWidth={labelWidth}
      />
    </div>
  )
}
