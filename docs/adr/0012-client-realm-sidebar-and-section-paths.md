---
status: accepted
---

# A Client opens as a realm: its own sidebar and a path per section

Opening a Client used to show one profile page with about ten horizontal tabs held in `?tab=`. Roadmap issue #83 flagged the crowding (the Client profile has about 10 tabs and Prospects 11), and the client sections are full modules (lists, filters, dialogs), not activity types on one record. So a Client now opens as a **Client realm**: the sidebar swaps from the workspace navigation to that Client's sections, and each section is a path. Decided 2026-12-03, as the Supabase and OpenRouter project-scope pattern, with the details of Attio's record page (a details panel, not a swapped sidebar) borrowed where they fit.

## Considered options

- **Keep the tab bar and thin it out.** Rejected: the tabs are modules, and the bar stays crowded however it is grouped.
- **Attio's layout: global sidebar kept, record tabs along the top and a details panel on the left.** Rejected for the sections, because Attio's tabs are activity types on one record. The details-panel idea is kept for Overview.
- **A global icon rail plus a second client panel.** Rejected for version 1: the most to build, with little gain.

## Consequences

- **Routes.** `/clients/:clientId/:section`, sections `overview`, `deliverables`, `tasks`, `campaigns`, `billing`, `proposals`, `documents`, `calendar` and `settings`. `/clients/:clientId` redirects to `overview`. The old `?tab=` links redirect to the matching path (`workflow` to `deliverables`, `management` to `settings`). The Deliverable detail stays at `/clients/:clientId/deliverables/:postId`, with Deliverables highlighted. `/clients/:clientId/edit` stays and keeps the realm sidebar with Settings highlighted. `/clients/create` stays outside the realm and, once the Client is created, lands on its Overview.
- **The "Workflow" tab is renamed "Deliverables"**, matching the glossary and the workspace sidebar.
- **The sidebar replaces the whole workspace navigation** inside a realm:
  - a "← All clients" link;
  - the Client's identity block (logo, name, tier);
  - sections in groups (Overview; Work: Deliverables, Tasks, Campaigns, Calendar; Business: Proposals, Billing, Documents; Manage: Settings), skipping empty groups;
  - the user footer.

  The collapsed rail and the mobile drawer show the same sections with tooltips. Deliverables, Tasks and Campaigns carry a muted count. The breadcrumb reads Clients > name > section.
- **Gates are unchanged.** Billing only for an external Client with finance access; Proposals and Documents are hidden without their permission; Campaigns' plan gating stays inside the page. A hidden or unknown section in a URL redirects to Overview.
- **The big profile header block goes.** The sidebar's identity block replaces it; each section gets the standard page title and subtitle, and Overview adds the Client's metrics row. "Quick Actions" (New Post, Record Transaction, Create Invoice) becomes a header action available from every section, with its dialogs owned by the realm layout.
- **The Internal client uses the same realm** at `/myorganization/:section`, with "← Dashboard" and the agency name; Billing stays external-only. The workspace sidebar's Workspace group becomes My Organization (a plain link into that realm), Team and Settings.
- **The realm is route-driven.** The sidebar picks its navigation from the URL, and the section list is a pure function of the Client and the caller's permissions, so it can be tested without the UI.
- **Prospects keep their current page for now.** The realm layout is built so Prospects can adopt it later, as their own change.
- **Out of scope for version 1:** a client switcher in the sidebar, a global icon rail beside the client panel, and the Prospects realm.
