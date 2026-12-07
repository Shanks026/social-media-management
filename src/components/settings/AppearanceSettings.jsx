import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { useTheme } from '@/components/misc/theme-provider'
import { cn } from '@/lib/utils'

const THEMES = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
]

// A small sketch of the app in each theme: sidebar, header and two lines.
function Preview({ value }) {
  const pane = (dark) => (
    <div className={cn('flex h-full w-full', dark ? 'bg-neutral-900' : 'bg-white')}>
      <div className={cn('w-1/4 border-r', dark ? 'border-neutral-800 bg-neutral-950' : 'border-neutral-200 bg-neutral-50')} />
      <div className="flex-1 space-y-1.5 p-2">
        <div className={cn('h-1.5 w-1/2 rounded-full', dark ? 'bg-neutral-700' : 'bg-neutral-300')} />
        <div className={cn('h-1.5 w-3/4 rounded-full', dark ? 'bg-neutral-800' : 'bg-neutral-200')} />
        <div className={cn('h-1.5 w-2/3 rounded-full', dark ? 'bg-neutral-800' : 'bg-neutral-200')} />
      </div>
    </div>
  )
  if (value === 'system') {
    return (
      <div className="relative h-full w-full">
        {pane(false)}
        <div className="absolute inset-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]">{pane(true)}</div>
      </div>
    )
  }
  return pane(value === 'dark')
}

/** Settings → Appearance: the app's theme, Light, Dark or the system's. */
export default function AppearanceSettings() {
  const { theme, setTheme } = useTheme()

  return (
    <div className="space-y-3">
      <div>
        <p className="text-[13px] font-medium text-foreground">Theme</p>
        <p className="text-[13px] text-muted-foreground">System follows your device's setting.</p>
      </div>
      <div className="grid grid-cols-3 gap-3" role="radiogroup" aria-label="Theme">
        {THEMES.map((t) => {
          const active = theme === t.value
          return (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setTheme(t.value)}
              className={cn(
                'group overflow-hidden rounded-lg border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active ? 'border-foreground/60 ring-1 ring-foreground/20' : 'hover:border-foreground/30',
              )}
            >
              <div className="aspect-[16/10] w-full overflow-hidden border-b">
                <Preview value={t.value} />
              </div>
              <div className="flex items-center gap-2 px-3 py-2 text-[13px]">
                <t.icon className="size-3.5 text-muted-foreground" />
                <span className="flex-1 font-medium">{t.label}</span>
                {active && <Check className="size-3.5" />}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
