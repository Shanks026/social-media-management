import { CustomFieldValue } from './CustomFieldValue'
import { FieldTypeIcon } from './FieldTypeIcon'
import { InlineCustomFieldValue } from './CustomFieldsList'

const WIDTHS = { long_text: '240px', multi_select: '200px', url: '200px', checkbox: '110px' }

/**
 * CustomTable columns for a list table's shown Custom fields (#323): the type
 * icon in the header, the value in the cell, edited in place when
 * `canWrite(row)` holds (a cell click never opens the row). An empty cell
 * stays empty.
 */
export function customFieldTableColumns({ fields, recordType, idOf = (row) => row.id, canWrite = () => false }) {
  return fields.map((f) => ({
    header: f.label,
    icon: (props) => <FieldTypeIcon type={f.type} {...props} />,
    width: WIDTHS[f.type] ?? '160px',
    align: f.type === 'money' || f.type === 'number' ? 'right' : undefined,
    render: (row) => {
      const value = row.custom_fields?.[f.key]
      if (!canWrite(row)) return <CustomFieldValue field={f} value={value} className="truncate" />
      return (
        <div className="min-w-0" onClick={(e) => e.stopPropagation()}>
          <InlineCustomFieldValue
            field={f}
            value={value}
            recordType={recordType}
            recordId={idOf(row)}
            writable
            emptyHint=""
          />
        </div>
      )
    },
  }))
}
