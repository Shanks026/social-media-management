---
name: empty-states
description: >
  Implement consistent empty states across all sections of the Tercero application.
  Use this skill whenever a list, table, tab, card widget, or page has no data to display.
  Triggers on: "empty state", "no data", "nothing to show", "update empty state",
  "add empty state", any section with a list that could have zero items, or when
  a component renders nothing when data is absent.
---

# Empty States in Tercero

## One component, two sizes

Every empty state is `<Empty>` from `@/components/ui/empty`, Attio style: no frame, a large emoji or an icon tile, a 16px medium title and a 14px muted sentence (14px and 13px at `size="sm"`), small buttons. The look lives in the component defaults, so **pass content, not classes**: no `className` on `Empty`, `EmptyTitle` or `EmptyDescription` (only layout such as `max-w-md` when a container needs it).

| Size | When | Markup |
| --- | --- | --- |
| default | Pages, tabs, large content areas | `<Empty>` |
| `size="sm"` | Dashboard and overview cards, popovers, dialogs, side panels | `<Empty size="sm">` |

Media, pick one:

- `<EmptyMedia>🤝</EmptyMedia>`: a large emoji, the default for pages and tabs.
- `<EmptyMedia variant="icon"><CalendarDays /></EmptyMedia>`: a lucide icon on a small raised tile, for compact cards and secondary panels. Never size the icon; the tile does.

```jsx
import { Empty, EmptyContent, EmptyHeader, EmptyTitle, EmptyDescription, EmptyMedia } from '@/components/ui/empty'

<Empty>
  <EmptyContent>
    <EmptyMedia>{isFiltered ? '🔍' : '🧾'}</EmptyMedia>
    <EmptyHeader>
      <EmptyTitle>{isFiltered ? 'No invoices found' : 'No invoices yet'}</EmptyTitle>
      <EmptyDescription>
        {isFiltered
          ? 'No invoices match your current filters. Try adjusting your search.'
          : 'Generate your first invoice and start tracking client billing.'}
      </EmptyDescription>
    </EmptyHeader>
    {isFiltered ? (
      <Button variant="link" size="sm" onClick={clearFilters}>Clear all filters</Button>
    ) : (
      <Button variant="outline" size="sm" onClick={handleCreate}>
        <Plus className="size-4" /> New Invoice
      </Button>
    )}
  </EmptyContent>
</Empty>

// A dashboard card
<Empty size="sm">
  <EmptyMedia variant="icon"><CalendarIcon /></EmptyMedia>
  <EmptyHeader>
    <EmptyTitle>No upcoming meetings</EmptyTitle>
  </EmptyHeader>
</Empty>
```

Rules:

- Buttons are `size="sm"`: `variant="outline"` to create, `variant="link"` to clear filters. Icons inside buttons take no margin; the button's gap spaces them.
- Two versions where a list can be filtered: truly empty (create CTA) and filtered (🔍 or `Search`, "Clear all filters").
- Compact cards have no CTA when the card header already has a `+` button.
- No hand-rolled empty states (dashed circles, bare `<p>No items</p>` blocks): use `<Empty>`. A table's own empty row (`CustomTable emptyMessage`) and picker "no results" lines are not empty states.
- Copy: one short title, at most one or two sentences, no em dashes.

---

## Section-by-Section Reference

### Clients (`/clients`)

- **Icon:** `UserStar` (lucide-react)
- **Title (empty):** `"Ready to scale your agency?"`
- **Description (empty):** `"Onboard your first partner to start managing their content strategy and workflow."`
- **CTA:** `"Onboard Your First Client"` → open create client dialog / navigate to `/clients/create`
- **Title (filtered):** `"No clients match your criteria"`
- **Description (filtered):** `"Adjust your filters or search terms to find specific client profiles."`
- **CTA (filtered):** `"Clear all filters"` (ghost/link)

### Posts (`/posts`)

- **Icon:** `LayoutGrid`
- **Title (empty):** `"No posts yet"`
- **Description (empty):** `"Create your first draft to start building content for your clients."`
- **CTA:** `"New Post"` → open `DraftPostForm` dialog or navigate to draft creation
- **Title (filtered):** `"No posts found"`
- **Description (filtered):** `"No posts match your current filters. Try adjusting your search or filter criteria."`
- **CTA (filtered):** `"Clear filters"` (ghost/link)

### Calendar (`/calendar`)

- **Icon:** `CalendarDays`
- **Title:** `"Nothing scheduled"`
- **Description:** `"No posts are scheduled for this period. Draft a post and pick a date to fill your calendar."`
- **CTA:** `"Schedule a Post"` → open `DraftPostForm` dialog (no filtered variant needed — calendar has date navigation not filters)

### Campaigns (`/campaigns` and `CampaignTab`)

- **Icon:** `Megaphone`
- **Title (empty):** `"No campaigns yet"`
- **Description (empty):** `"Group posts into campaigns to manage initiatives, track budgets, and share review links with clients."`
- **CTA:** `"Create your first campaign"` → open create campaign dialog
- **Title (filtered):** `"No campaigns found"`
- **Description (filtered):** `"We couldn't find any campaigns matching your current filters."`
- **CTA (filtered):** `"Clear all filters"` (link)

### Proposals (`/proposals` and `ProposalTab`)

- **Icon:** `FileText`
- **Title (empty):** `"No proposals yet"`
- **Description (empty):** `"Send your first proposal to a client to outline project scope, pricing, and deliverables."`
- **CTA:** `"Create your first proposal"` → open create proposal dialog
- **Title (filtered/tab):** `"No proposals found"`
- **Description (filtered/tab):** `"No proposals match your current filters."`

### Documents (`/documents` and `DocumentsTab`)

- **Icon (empty):** `FolderOpen`
- **Icon (filtered):** `Search`
- **Title (empty):** `"No documents yet"`
- **Description (empty):** `"Upload a contract, brief, or brand asset to keep everything in one place."`
- **CTA:** None — the upload button lives in the page toolbar, not the empty state
- **Title (filtered):** `"No documents match your filters"`
- **Description (filtered):** `"Adjust your filters to find what you're looking for."`
- **CTA (filtered):** `"Clear all filters"` (ghost)

### Meetings (`/operations/meetings`)

- **Icon:** `Calendar`
- **Title (empty):** `"No meetings scheduled"`
- **Description (empty):** `"Schedule a meeting to stay on top of client calls, check-ins, and reviews."`
- **CTA:** `"Schedule a Meeting"` → open `CreateMeetingDialog`
- **Title (filtered):** `"No meetings found"`
- **Description (filtered):** `"Schedule a new meeting or adjust your filters."`

### Notes (`/operations/notes`)

- **Icon:** `StickyNote`
- **Title (empty):** `"No notes yet"`
- **Description (empty):** `"Capture important reminders, action items, or client instructions here."`
- **CTA:** `"New Note"` → create a note and open its editor page (`useCreateNote`, then `/operations/notes/:noteId`)
- **Title (filtered):** `"No notes found"`
- **Description (filtered):** `"No notes match your current filters."`

### Finance — Invoices (`/finance/invoices`)

- **Icon:** `Receipt`
- **Title (empty):** `"No invoices yet"`
- **Description (empty):** `"Generate your first invoice and start tracking client billing."`
- **CTA:** `"New Invoice"` → open create invoice dialog
- **Title (filtered):** `"No invoices found"`
- **Description (filtered):** `"No invoices match your current filters."`

### Finance — Expenses / Ledger (`/finance/ledger`)

- **Icon:** `TrendingDown`
- **Title (empty):** `"No expenses recorded"`
- **Description (empty):** `"Log your agency's spending to keep finances accurate."`
- **CTA:** `"Add Expense"` → open create expense dialog

### Finance — Subscriptions (`/finance/subscriptions`)

- **Icon:** `CreditCard`
- **Title (empty):** `"No subscriptions tracked"`
- **Description (empty):** `"Track recurring software or service costs your agency pays for clients."`
- **CTA:** `"Add Subscription"` → open create subscription dialog

### Team Members (`/settings` → Team tab)

- **Icon:** `Users`
- **Title (empty):** `"Just you for now"`
- **Description (empty):** `"Invite a teammate to collaborate on client accounts and share the workload."`
- **CTA:** `"Copy Invite Link"` → copy the invite link to clipboard (same as the existing invite button in the header)
- Note: No filtered variant — team list has no search/filter

### Dashboard — Meetings Widget (compact inline)

- **Icon:** `CalendarIcon` (h-4 w-4)
- **Label:** `"No upcoming meetings"`
- **Pattern:** Compact inline (Pattern 1)

### Dashboard — Notes Widget (compact inline)

- **Icon:** `FileText` (h-4 w-4)
- **Label:** `"No pending notes"`
- **Pattern:** Compact inline (Pattern 1)

---

## Import Reference

```jsx
// Empty state components
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
  EmptyMedia,
} from '@/components/ui/empty'

// Icons — use only these per section
import {
  UserStar, // clients
  LayoutGrid, // posts
  CalendarDays, // calendar page
  CalendarIcon, // meetings widget + meetings page
  Megaphone, // campaigns
  FileText, // proposals, notes widget
  StickyNote, // notes page
  FolderOpen, // documents (empty)
  Search, // documents (filtered) + any filtered state
  Receipt, // invoices
  TrendingDown, // expenses
  CreditCard, // subscriptions
  Users, // team
  Plus, // all CTA buttons
} from 'lucide-react'
```

---

## What NOT to do

- Don't add classes to restyle `Empty`, `EmptyTitle` or `EmptyDescription`; change `src/components/ui/empty.jsx` instead.
- Don't frame empty states (dashed borders, tinted boxes, rounded-2xl panels) or animate them.
- Don't use filled (`default`) CTA buttons except as the second of two choices; never a large or rounded-full one.
- Don't show the same text for filtered and unfiltered states, or a create CTA in a filtered state.
- Don't hardcode colours; the component's tokens handle light and dark.

## Checklist

- [ ] `<Empty>` (page or tab) or `<Empty size="sm">` (card, popover, dialog)
- [ ] Emoji media for pages and tabs; icon tile for compact cards
- [ ] Filtered and unfiltered versions where the list has search or filters
- [ ] CTA `size="sm"`, outline to create, link to clear filters
- [ ] No className overrides on the Empty parts
