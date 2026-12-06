import { useCallback, useMemo, useState } from 'react'

import { useAuth } from '@/context/AuthContext'
import { useCustomFields } from '@/api/customFields'
import { activeFields } from '@/lib/domain/customFields'
import { columnStorageKey, readColumnChoice, writeColumnChoice } from '@/lib/customFieldColumns'

const storage = typeof window === 'undefined' ? null : window.localStorage

/**
 * The Custom field columns this person shows on a list table (#323): the
 * active fields of `recordType`, which of them are picked (remembered in the
 * browser per person, workspace and record type), and a toggle.
 */
export function useCustomFieldColumns(recordType) {
  const { user, workspaceUserId } = useAuth()
  const { data: fields = [] } = useCustomFields(recordType)
  const key = columnStorageKey({ userId: user?.id, workspaceId: workspaceUserId, recordType })
  // Re-read the remembered choice when the person or workspace resolves.
  const [choice, setChoice] = useState(() => ({ key, picked: readColumnChoice(storage, key) }))
  if (choice.key !== key) setChoice({ key, picked: readColumnChoice(storage, key) })
  const picked = choice.key === key ? choice.picked : readColumnChoice(storage, key)

  const active = useMemo(() => activeFields(fields), [fields])
  // A remembered Key counts only while its field is active.
  const shown = useMemo(() => {
    const live = new Set(active.map((f) => f.key))
    return picked.filter((k) => live.has(k))
  }, [picked, active])

  const toggle = useCallback(
    (fieldKey, on) => {
      setChoice((current) => {
        const kept = current.picked.filter((k) => k !== fieldKey)
        const next = on ? [...kept, fieldKey] : kept
        writeColumnChoice(storage, key, next)
        return { key, picked: next }
      })
    },
    [key],
  )

  const shownFields = useMemo(() => shown.map((k) => active.find((f) => f.key === k)), [shown, active])

  return { fields: active, shown, shownFields, toggle }
}
