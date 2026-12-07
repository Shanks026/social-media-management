# Routing Conventions

How React Router is configured in Tercero (`src/App.jsx`). `AppRoutes` is the only router; read it before adding a route.

## Route Structure

```
Public (no session needed; each token route has a `/x/*` sibling → PublicNotFound):
/policies                    → PoliciesPage
/review/:token               → PublicReview
/campaign-review/:token      → CampaignReview
/proposal/:token             → ProposalReview
/join/:token                 → JoinTeam
/login, /signup              → LoginPage, SignupPage (PublicOnlyRoute: a signed-in user goes to /dashboard)
/review/*, /campaign-review/*, /proposal/*, /join/*  → PublicNotFound

Signed in, outside the shell (no sidebar or header):
/                            → redirect to /dashboard
/trial-expired, /subscription-expired → PlanExpired
/no-access                   → NoWorkspaceAccess
/welcome                     → WelcomePage

Signed in, inside TrialGuardedShell (AppShell; sends locked plans to the expiry pages and removed members to /no-access):
/dashboard, /chat, /clients, /campaigns, /campaigns/:campaignId,
/deliverables, /tasks, /tasks/:taskId, /operations/notes, /operations/notes/:noteId,
/operations/meetings, /calendar, /settings, /team, /help
/settings                                         (redirects to /dashboard?settings=<section>; old ?tab= values map to sections)
/myorganization                                   (setup page; once the Internal client exists it redirects to /myorganization/overview, or to the section named by an old ?tab=)
/myorganization/:section                          (the Internal client's realm: same sections as a Client, never billing)
/clients/:clientId                                (Client realm: redirects to overview, or to the section named by an old ?tab=)
/clients/:clientId/:section                       (section: overview, deliverables, tasks, campaigns, billing, proposals, documents, calendar, settings; a hidden or unknown one redirects to overview)
/clients/:clientId/deliverables/:postId
/clients/create, /clients/:clientId/edit          (canCreateClients)
/prospects, /prospects/:prospectId                (prospects)
/proposals, /proposals/:proposalId                (proposals)
/submissions                                      (isTeamMember)
/approvals                                        (canSendDeliverables)
/documents                                        (hasDocuments)
/reports                                          (reports)
/billing                                          (canBilling; redirects to /dashboard?settings=billing; old scroll=true opens the plan change request)
/finance                                          (finance) → FinanceLayout
  /finance/overview, /finance/subscriptions, /finance/ledger, /finance/invoices
  /finance redirects to /finance/overview

Redirects:
/posts                       → /deliverables
/clients/:clientId/posts/:postId → /clients/:clientId/deliverables/:postId (LegacyPostRedirect)

Catch-all (`*`):
  signed in  → NotFound
  signed out → redirect to /login
```

## Guards

- **Session.** `AppRoutes` splits the tree on `session`. Nothing mounts until `loading` is false, so a refresh never redirects to login early.
- **Permission.** Wrap the element in `<RequirePermission cap="…">` with a capability from `usePermissions()`. A user without it goes to `/dashboard`. The capability is in the table above in parentheses.
- **Plan.** A plan gate is a route component that reads `useSubscription()` and renders `PlanUpgradePrompt` when the flag is off: `SubscriptionsRoute`, `ReportsRoute`, `ChatRoute` in `App.jsx`. Campaigns gate inside the page.
- Do not add auth logic inside individual pages; use these guards.

## Adding a New Route

1. Lazy-import the page at the top of `App.jsx`.
2. Add the `<Route>` in the right group above: public, outside the shell, or inside `TrialGuardedShell`.
3. Add its permission or plan guard the way its neighbours do.
4. Add it to the list above. A test fails when a route is missing here.
5. Add a sidebar entry if it is reachable from the nav.

## Client-Side Only

Fully client-side SPA (no SSR); `react-router-dom` v7 with `BrowserRouter`. Data fetching happens after mount through React Query.
