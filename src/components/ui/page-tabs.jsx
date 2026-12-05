import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

/**
 * A page's tab bar (status, view or section tabs): underline tabs with a
 * muted count beside each label. It scrolls sideways instead of wrapping or
 * overflowing, so a long list of statuses fits any width, and the hairline
 * under it always spans the full width.
 *
 * `tabs` is `[{ value, label, count?, icon? }]`. A count of 0 still shows
 * (muted); leave `count` undefined to show none. It renders the bar only:
 * keep the content the tab controls in the page.
 */
export function PageTabs({ tabs, value, onValueChange, className }) {
  return (
    <Tabs value={value} onValueChange={onValueChange} className={cn('w-full', className)}>
      <div className="overflow-x-auto border-b border-border/40 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <TabsList variant="underline" className="w-max min-w-full border-none">
          {tabs.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.icon && <tab.icon className="size-3.5" />}
              {tab.label}
              {tab.count !== undefined && tab.count !== null && (
                <span className="text-xs font-normal tabular-nums text-muted-foreground/70">{tab.count}</span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
    </Tabs>
  )
}
