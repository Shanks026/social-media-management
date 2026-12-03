import { Search, X } from 'lucide-react'

import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

/**
 * The row of search, filters and view controls under a page's header or tabs.
 * Controls inside are 32px: a Select takes `size="sm"`, a Button `size="sm"`,
 * and text is 13px (`TOOLBAR_CONTROL`). Put filters first and push the view
 * controls right with `ml-auto` on a child.
 */
export function Toolbar({ className, ...props }) {
  return <div className={cn('flex flex-wrap items-center gap-2', className)} {...props} />
}

/** Class for a toolbar Select trigger or outline button (pair with size="sm"). */
export const TOOLBAR_CONTROL = 'h-8 text-[13px] shadow-none'

export function ToolbarSearch({ value, onChange, placeholder = 'Search', label, className }) {
  return (
    <div className={cn('relative w-full sm:w-60', className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        className="h-8 pl-8 pr-8 text-[13px] shadow-none md:text-[13px]"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  )
}
