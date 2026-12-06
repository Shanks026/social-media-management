import { AlignLeft, Calendar, CircleDollarSign, CircleDot, Hash, Link, ListChecks, SquareCheck, Type } from 'lucide-react'

import { fieldType } from '@/lib/domain/customFields'
import { cn } from '@/lib/utils'

const ICONS = { Type, AlignLeft, Hash, CircleDollarSign, Calendar, SquareCheck, Link, CircleDot, ListChecks }

/** The lucide icon of a Custom field type. */
export function FieldTypeIcon({ type, className }) {
  const Icon = ICONS[fieldType(type).icon] ?? Type
  return <Icon aria-hidden className={cn('size-3.5 shrink-0 text-muted-foreground', className)} />
}
