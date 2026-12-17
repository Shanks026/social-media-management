import { lazy, Suspense, useEffect } from 'react'
import { AlertTriangle, Bell, Building2, CreditCard, FileText, ListChecks, Lock, Palette, SlidersHorizontal, User } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useAuth } from '@/context/AuthContext'
import { usePermissions } from '@/api/usePermissions'
import { useSubscription } from '@/api/useSubscription'
import { useSettingsWindow } from '@/hooks/useSettingsWindow'
import { cn } from '@/lib/utils'

import ProfileSettings from '@/pages/settings/ProfileSettings'
import AgencySettings from '@/pages/settings/AgencySettings'
import InvoiceSettings from '@/pages/settings/InvoiceSettings'
import DangerZone from '@/pages/settings/DangerZone'
import AppearanceSettings from './AppearanceSettings'

// The heavier sections load when first opened, not with the shell.
const VocabularyListsSettings = lazy(() => import('@/pages/settings/VocabularyListsSettings'))
const CustomFieldsSettings = lazy(() => import('@/pages/settings/CustomFieldsSettings'))
const BillingSection = lazy(() =>
  import('@/pages/billingAndUsage/BillingUsage').then((m) => ({ default: m.BillingSection })),
)

/**
 * Settings as one window over the page, Claude style: grouped sections on
 * the left, the chosen section on the right. Open with `?settings=<key>` on
 * any page (useSettingsWindow) or Ctrl/Cmd + comma. Sections a person may
 * not see are left out, the same rules the old Settings page used: Agency
 * for Admins (Owner edits, Admin views), Invoicing and Danger zone for the
 * Owner. Everyone reads Lists and Fields; Owner and Admin edit them (#303,
 * #319). Billing (plan, limits and usage) for whoever has canBilling;
 * /billing redirects here. Team is a full page (/team), not a section.
 */
const SECTIONS = [
  {
    group: 'Account',
    items: [
      { key: 'profile', label: 'Profile', icon: User, description: 'Your name, photo and contact details.' },
      { key: 'notifications', label: 'Notifications', icon: Bell, description: 'What reaches your inbox. Everything else stays in the app.' },
      { key: 'security', label: 'Security', icon: Lock, description: 'Your password.' },
      { key: 'appearance', label: 'Appearance', icon: Palette, description: 'How Tercero looks on this device.' },
    ],
  },
  {
    group: 'Workspace',
    items: [
      { key: 'agency', label: 'Agency', icon: Building2, description: 'Your agency’s name, logos, contact details, currency and platforms.', can: 'admin' },
      { key: 'lists', label: 'Lists', icon: ListChecks, description: 'The choices your team picks from. Renaming a value keeps every record that uses it.' },
      { key: 'fields', label: 'Fields', icon: SlidersHorizontal, description: 'Custom fields your agency tracks on Clients, Prospects and Deliverables.' },
      { key: 'invoicing', label: 'Invoicing', icon: FileText, description: 'Who signs your invoices.', can: 'owner' },
    ],
  },
  {
    group: 'Plan',
    items: [
      { key: 'billing', label: 'Usage & billing', icon: CreditCard, description: 'Your plan, what it includes and how much you use.', can: 'billing' },
    ],
  },
  {
    group: null,
    items: [
      { key: 'danger', label: 'Danger zone', icon: AlertTriangle, description: 'Irreversible actions for the whole workspace.', can: 'owner', danger: true },
    ],
  },
]

function SectionBody({ sectionKey, isOwner, agency }) {
  switch (sectionKey) {
    case 'profile':
    case 'notifications':
    case 'security':
      return <ProfileSettings section={sectionKey} />
    case 'appearance':
      return <AppearanceSettings />
    case 'agency':
      return (
        <>
          {!isOwner && (
            <p className="mb-5 rounded-md border bg-muted/40 px-3 py-2 text-[13px] text-muted-foreground">
              View only. The workspace owner edits these settings.
            </p>
          )}
          {/* Admin view-only: every control disabled; the owner edits freely. */}
          <fieldset disabled={!isOwner} className="m-0 min-w-0 border-0 p-0 disabled:opacity-100">
            <AgencySettings {...agency} />
          </fieldset>
        </>
      )
    case 'lists':
      return <VocabularyListsSettings />
    case 'fields':
      return <CustomFieldsSettings />
    case 'invoicing':
      return <InvoiceSettings />
    case 'billing':
      return <BillingSection />
    case 'danger':
      return <DangerZone />
    default:
      return null
  }
}

// The window sits beside the shell's <Outlet>, so it gets the agency row and
// its refresher as props, not from the outlet context.
export function SettingsWindow({ agencySettings, refreshAgency }) {
  const { section, isOpen, open, close } = useSettingsWindow()
  const { user, workspaceUserId } = useAuth()
  const { isAdmin, canBilling } = usePermissions()
  const isOwner = !!user?.id && user.id === workspaceUserId
  // Fields stays open to read; on a Plan without it the section shows a lock (#317).
  const { data: sub } = useSubscription()
  const fieldsLocked = !!sub && !sub.custom_fields

  const can = { owner: isOwner, admin: isAdmin, billing: canBilling }
  const allowed = (item) => !item.can || can[item.can]
  const groups = SECTIONS.map((g) => ({ ...g, items: g.items.filter(allowed) })).filter((g) => g.items.length)
  const all = groups.flatMap((g) => g.items)
  // Usage was folded into Billing; old ?settings=usage links still land there.
  const key = section === 'usage' ? 'billing' : section
  const active = all.find((i) => i.key === key) ?? all[0]

  // Ctrl/Cmd + comma opens Settings from anywhere, as in most desktop apps.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault()
        open('profile')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <Dialog open={isOpen} onOpenChange={(o) => !o && close()}>
      <DialogContent className="flex h-[min(720px,90svh)] max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[960px] sm:flex-row">
        {/* Sections */}
        <nav className="shrink-0 border-b bg-muted/30 p-2.5 sm:w-48 sm:border-r sm:border-b-0" aria-label="Settings sections">
          <p className="px-2 pt-1 pb-3 text-[13px] font-semibold text-foreground">Settings</p>
          <div className="flex gap-1 overflow-x-auto sm:flex-col sm:gap-4 sm:overflow-visible">
            {groups.map((g, gi) => (
              <div key={g.group ?? `g${gi}`} className="flex gap-0.5 sm:flex-col">
                {g.group && (
                  <p className="hidden px-2 pb-1 text-xs text-muted-foreground sm:block">{g.group}</p>
                )}
                {g.items.map((item) => {
                  const isActive = item.key === active?.key
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => open(item.key)}
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        'flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-left text-[13px] transition-colors',
                        isActive ? 'bg-background font-medium shadow-xs ring-1 ring-border' : 'hover:bg-muted',
                        item.danger ? 'text-destructive' : 'text-foreground',
                      )}
                    >
                      <item.icon className={cn('size-3.5 shrink-0', !item.danger && 'text-muted-foreground')} />
                      {item.label}
                      {item.key === 'fields' && fieldsLocked && (
                        <Lock className="ml-auto size-3 shrink-0 text-muted-foreground" aria-label="Available on Velocity & Quantum" />
                      )}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </nav>

        {/* The section */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="shrink-0 border-b px-6 py-4 pr-12 sm:px-8">
            <DialogTitle className={cn('text-base font-semibold', active?.danger && 'text-destructive')}>
              {active?.label}
            </DialogTitle>
            <DialogDescription className="text-[13px]">{active?.description}</DialogDescription>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 sm:px-8">
            <Suspense fallback={<p className="text-[13px] text-muted-foreground">Loading…</p>}>
              {active && <SectionBody sectionKey={active.key} isOwner={isOwner} agency={{ agencySettings, refreshAgency }} />}
            </Suspense>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export default SettingsWindow
