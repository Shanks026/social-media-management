import { FlaskConical } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { cn } from '@/lib/utils'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  DEV_SERVER,
  PREVIEW_ROLES,
  setDevRolePreview,
  useDevRolePreview,
} from '@/lib/devRolePreview'

const LABELS = { owner: 'Owner', admin: 'Admin', member: 'Member' }
const REAL = 'real'

/**
 * Dev server only: view the app as another role. The UI follows the picked
 * role; the database still answers as the signed-in user.
 */
export function DevRoleSwitcher() {
  const { userRole } = useAuth()
  const preview = useDevRolePreview()
  if (!DEV_SERVER) return null

  return (
    <Select
      value={preview ?? REAL}
      onValueChange={(value) => setDevRolePreview(value === REAL ? null : value)}
    >
      <SelectTrigger
        size="sm"
        title="Dev only: preview the app as another role"
        className={cn(
          'h-7 gap-1.5 border-dashed px-2 text-[12px] text-muted-foreground',
          preview && 'border-amber-500/60 text-amber-600 dark:text-amber-400',
        )}
      >
        <FlaskConical className="size-3.5" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        <SelectItem value={REAL}>Real role ({LABELS[userRole] ?? userRole ?? 'none'})</SelectItem>
        {PREVIEW_ROLES.map((role) => (
          <SelectItem key={role} value={role}>
            View as {LABELS[role]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
