import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export function CustomTable({ columns, data, isLoading, onRowClick }) {
  return (
    <div className="overflow-hidden rounded-lg border bg-card/0">
      <Table>
        {/* COLGROUP: Defines the skeleton of the column widths */}
        <colgroup>
          {columns.map((col, index) => (
            <col key={`col-${index}`} style={{ width: col.width || 'auto' }} />
          ))}
        </colgroup>

        <TableHeader className="bg-transparent">
          <TableRow>
            {columns.map((col, index) => (
              <TableHead
                key={index}
                className={cn(
                  'h-8 border-r border-border/50 px-3 text-xs font-normal text-muted-foreground last:border-r-0',
                  col.headerClassName,
                )}
              >
                {col.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {isLoading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <TableRow key={i}>
                <TableCell colSpan={columns.length} className="h-11 px-3">
                  <Skeleton className="h-4 w-full opacity-50" />
                </TableCell>
              </TableRow>
            ))
          ) : data.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={columns.length}
                className="h-24 text-center text-muted-foreground"
              >
                No records found.
              </TableCell>
            </TableRow>
          ) : (
            data.map((item) => (
              <TableRow
                key={item.id}
                className="group hover:bg-muted/30 transition-colors cursor-pointer"
                onClick={() => onRowClick?.(item)}
              >
                {columns.map((col, index) => (
                  <TableCell
                    key={index}
                    className={cn('border-r border-border/50 px-3 py-2 last:border-r-0', col.cellClassName)}
                  >
                    {col.render ? col.render(item) : item[col.key]}
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  )
}
