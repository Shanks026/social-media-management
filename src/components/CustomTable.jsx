import {
  Table,
  TableBody,
  TableCell,
  TableFrame,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/**
 * The app's list table, Attio style: compact 40px rows, 13px text, thin
 * column dividers, a muted header with an optional icon per column, and the
 * first column pinned while the rest scroll sideways.
 *
 * Column: { header, icon?, width?, align?: 'right', render?(row) | key,
 *           headerClassName?, cellClassName? }
 * An empty cell stays empty: render null rather than a placeholder.
 */
export function CustomTable({ columns, data = [], isLoading, onRowClick, emptyMessage = 'No records found.' }) {
  const pinned = (index) => index === 0 && 'sticky left-0 z-[1] bg-background group-hover:bg-muted/40'

  return (
    <TableFrame>
      <Table>
        <colgroup>
          {columns.map((col, index) => (
            <col key={`col-${index}`} style={{ width: col.width || 'auto' }} />
          ))}
        </colgroup>

        <TableHeader>
          <TableRow>
            {columns.map((col, index) => {
              const Icon = col.icon
              return (
                <TableHead
                  key={index}
                  className={cn(
                    pinned(index),
                    col.align === 'right' && 'text-right',
                    col.headerClassName,
                  )}
                >
                  <span className={cn('inline-flex items-center gap-1.5', col.align === 'right' && 'flex-row-reverse')}>
                    {Icon && <Icon className="size-3.5 shrink-0 text-muted-foreground/70" />}
                    {col.header}
                  </span>
                </TableHead>
              )
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {isLoading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <TableRow key={i} className="hover:bg-transparent">
                {columns.map((col, index) => (
                  <TableCell key={index}>
                    <Skeleton className={cn('h-3.5 opacity-60', index === 0 ? 'w-36' : 'w-16')} />
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : data.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={columns.length} className="h-24 text-center text-muted-foreground">
                {emptyMessage}
              </TableCell>
            </TableRow>
          ) : (
            data.map((item) => (
              <TableRow
                key={item.id}
                className={cn('group', onRowClick && 'cursor-pointer')}
                onClick={() => onRowClick?.(item)}
              >
                {columns.map((col, index) => (
                  <TableCell
                    key={index}
                    className={cn(
                      pinned(index),
                      col.align === 'right' && 'text-right tabular-nums',
                      col.cellClassName,
                    )}
                  >
                    {col.render ? col.render(item) : item[col.key]}
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </TableFrame>
  )
}
