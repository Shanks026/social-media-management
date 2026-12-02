import { useState } from 'react'
import { SmilePlus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

/**
 * The smiley button in a row's actions, opening the emoji grid. Open to
 * everyone who can see the row; `onPick(emoji)` toggles the caller's reaction.
 */
export function ReactionPicker({ emojis, onPick, className, iconClassName = 'size-3.5' }) {
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn('text-muted-foreground hover:text-foreground p-1', className)}
          title="Add reaction"
          aria-label="Add reaction"
        >
          <SmilePlus className={iconClassName} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto p-1.5">
        <div className="grid grid-cols-6 gap-0.5">
          {emojis.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => { setOpen(false); onPick(emoji) }}
              className="flex items-center justify-center size-8 rounded-md text-lg hover:bg-muted transition-colors"
            >
              {emoji}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
