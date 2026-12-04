import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

// Attio-style empty state: quiet and small. No frame, a large emoji (or an
// icon tile), a 16px medium title and a 14px muted sentence (14px and 13px at size="sm"),
// small buttons.
// Everything lives in the defaults, so callers pass content, not classes.
// `size="sm"` tightens it for popovers, dialogs and dashboard cards.

const emptyVariants = cva(
  "flex min-w-0 flex-1 flex-col items-center justify-center text-center text-balance",
  {
    variants: {
      size: {
        default: "gap-4 px-6 py-16",
        sm: "gap-3 px-4 py-8",
      },
    },
    defaultVariants: { size: "default" },
  }
)

function Empty({
  className,
  size,
  ...props
}) {
  return (
    <div
      data-slot="empty"
      data-size={size ?? "default"}
      className={cn(emptyVariants({ size }), className)}
      {...props} />
  );
}

function EmptyHeader({
  className,
  ...props
}) {
  return (
    <div
      data-slot="empty-header"
      className={cn("flex max-w-sm flex-col items-center gap-1 text-center", className)}
      {...props} />
  );
}

const emptyMediaVariants = cva(
  "flex shrink-0 items-center justify-center [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        // A large emoji: the app's decorative mark for empty moments.
        default: "mb-1 text-4xl leading-none select-none",
        // An icon on a small raised tile, Attio's own treatment.
        icon: "mb-1 size-10 rounded-lg border bg-background text-muted-foreground shadow-xs [&_svg:not([class*='size-'])]:size-5",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function EmptyMedia({
  className,
  variant = "default",
  ...props
}) {
  return (
    <div
      data-slot="empty-icon"
      data-variant={variant}
      aria-hidden
      className={cn(emptyMediaVariants({ variant, className }))}
      {...props} />
  );
}

function EmptyTitle({
  className,
  ...props
}) {
  return (
    <div
      data-slot="empty-title"
      className={cn("text-base font-medium text-foreground [[data-size=sm]_&]:text-sm", className)}
      {...props} />
  );
}

function EmptyDescription({
  className,
  ...props
}) {
  return (
    <div
      data-slot="empty-description"
      className={cn(
        "max-w-sm text-sm/relaxed text-muted-foreground [[data-size=sm]_&]:max-w-xs [[data-size=sm]_&]:text-[13px]/relaxed [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-foreground",
        className
      )}
      {...props} />
  );
}

// Holds the media, header and actions as one centred stack; buttons inside
// should be size="sm".
function EmptyContent({
  className,
  ...props
}) {
  return (
    <div
      data-slot="empty-content"
      className={cn(
        "flex w-full max-w-sm min-w-0 flex-col items-center gap-3 text-sm text-balance",
        className
      )}
      {...props} />
  );
}

export {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
  EmptyMedia,
}
