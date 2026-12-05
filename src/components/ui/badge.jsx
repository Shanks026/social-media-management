import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"
import { toneClasses } from "@/lib/statusTone"

// Attio-style badge, the one used on the auth screens: small, softly
// rounded, a light tint with darker text, an optional coloured dot instead
// of an icon. Colour comes from a variant or from `tone`, a status colour
// family ('blue', 'green', 'orange', ...) shared with statusTone.
const badgeVariants = cva(
  "inline-flex items-center justify-center gap-1.5 rounded-md font-medium w-fit whitespace-nowrap shrink-0 leading-none [&>svg]:size-3 [&>svg]:pointer-events-none focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:border-destructive transition-[color,box-shadow] overflow-hidden",
  {
    variants: {
      variant: {
        neutral: "bg-muted text-foreground/80",
        secondary: "bg-muted text-foreground/80",
        outline: "border border-border text-foreground/80",
        destructive: "bg-red-100 text-red-800 dark:bg-red-500/10 dark:text-red-400",
        solid: "bg-primary text-primary-foreground",
        // Colour supplied by `tone` or the caller's className.
        none: "",
      },
      size: {
        sm: "h-[18px] px-1.5 text-[11px]",
        default: "h-[22px] px-1.5 text-xs",
      },
    },
    defaultVariants: {
      variant: "neutral",
      size: "default",
    },
  }
)

function Badge({
  className,
  variant,
  size,
  tone,
  dot = false,
  asChild = false,
  children,
  ...props
}) {
  const Comp = asChild ? Slot : "span"
  const t = tone ? toneClasses(tone) : null

  return (
    <Comp
      data-slot="badge"
      className={cn(badgeVariants({ variant: t ? "none" : variant, size }), t?.badge, className)}
      {...props}>
      {dot && !asChild && (
        <span className={cn("size-1.5 shrink-0 rounded-full bg-current", t?.dot)} aria-hidden />
      )}
      {children}
    </Comp>
  );
}

export { Badge, badgeVariants }
