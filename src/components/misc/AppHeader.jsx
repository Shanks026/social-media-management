import { initials } from '@/lib/format'
import { HeaderBreadcrumbs } from './HeaderBreadcrumbs'
import { useHeader } from './header-context'
import { SidebarTrigger, useSidebar } from '@/components/ui/sidebar'
import { useSubscription } from '@/api/useSubscription'
import { usePermissions } from '@/api/usePermissions'
import { Badge } from '@/components/ui/badge'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { DevRoleSwitcher } from './DevRoleSwitcher'
import { useSettingsWindow } from '@/hooks/useSettingsWindow'

/**
 * The Owner's plan reminder: one small badge that opens Usage & billing. Shown
 * through a trial and when a paid Plan is about to end; red once it is urgent.
 */
function PlanBadge({ sub }) {
  const { open: openSettings } = useSettingsWindow()

  const onTrial = !!sub.trial_phase
  const phase = onTrial ? sub.trial_phase : sub.sub_phase
  if (!phase || (!onTrial && (sub.is_trial || phase === 'active'))) return null

  const name = onTrial ? 'Trial' : 'Plan'
  const days = onTrial ? sub.trial_days_remaining : sub.sub_days_remaining
  const text =
    phase === 'grace'
      ? `${name} expired`
      : days === 0
        ? `${name} ends today`
        : `${name}, ${days} day${days === 1 ? '' : 's'} left`
  const tone = phase === 'critical' || phase === 'grace' ? 'red' : phase === 'warning' ? 'amber' : undefined

  return (
    <button
      type="button"
      onClick={() => openSettings('billing')}
      className="flex cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Badge tone={tone}>{text}</Badge>
    </button>
  )
}

const APP_NAME = 'Tercero'
const DEFAULT_ICON = '/TerceroIcon.svg'

export function AppHeader({ agencySettings }) {
  const { header } = useHeader()
  const { state: sidebarState } = useSidebar()
  const { data: sub } = useSubscription()
  const { canBilling } = usePermissions()

  const name =
    agencySettings?.name ||
    agencySettings?.agency_name ||
    sub?.agency_name ||
    APP_NAME
  const logo = agencySettings?.logo_url || sub?.logo_url
  const isTercero = name === APP_NAME || !name

  return (
    <header className="sticky top-0 z-50 flex shrink-0 h-12 items-center px-4 md:px-6 border-b w-full bg-background/80 backdrop-blur-md">
      {/* --- MOBILE LOGO SECTION --- */}
      <div className="flex items-center md:hidden">
        <div
          className={`flex shrink-0 items-center justify-center overflow-hidden rounded-lg ${
            isTercero ? 'size-7' : 'size-8 shadow-sm bg-background'
          }`}
        >
          {logo ? (
            <img
              src={logo}
              alt={name}
              className="size-full object-cover rounded-lg"
              onError={(e) => {
                const parent = e.target.parentElement
                if (parent) {
                  const fallback = document.createElement('div')
                  fallback.className = 'size-6 bg-foreground'
                  fallback.style.maskImage = `url(${DEFAULT_ICON})`
                  fallback.style.maskRepeat = 'no-repeat'
                  fallback.style.maskPosition = 'center'
                  fallback.style.maskSize = 'contain'
                  fallback.style.webkitMaskImage = `url(${DEFAULT_ICON})`
                  fallback.style.webkitMaskRepeat = 'no-repeat'
                  fallback.style.webkitMaskPosition = 'center'
                  fallback.style.webkitMaskSize = 'contain'
                  parent.innerHTML = ''
                  parent.appendChild(fallback)
                }
              }}
            />
          ) : isTercero ? (
            <div
              className="size-5 bg-foreground"
              style={{
                maskImage: `url(${DEFAULT_ICON})`,
                maskRepeat: 'no-repeat',
                maskPosition: 'center',
                maskSize: 'contain',
                WebkitMaskImage: `url(${DEFAULT_ICON})`,
                WebkitMaskRepeat: 'no-repeat',
                WebkitMaskPosition: 'center',
                WebkitMaskSize: 'contain',
              }}
            />
          ) : (
            <div className="flex size-full items-center justify-center bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 rounded-lg">
              <span className="text-[10px] font-black uppercase tracking-tighter">
                {initials(name || APP_NAME)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* --- DESKTOP: SIDEBAR TOGGLE + BREADCRUMBS --- */}
      <div className="hidden md:flex items-center gap-2">
        {sidebarState === 'collapsed' && (
          <SidebarTrigger className="-ml-1.5 size-7 text-muted-foreground hover:text-foreground" />
        )}
        <HeaderBreadcrumbs breadcrumbs={header.breadcrumbs} />
      </div>

      {/* --- RIGHT ACTIONS SECTION --- */}
      <div className="ml-auto flex items-center gap-2">
        <DevRoleSwitcher />
        {canBilling && sub && <PlanBadge sub={sub} />}
        {header.actions}
        <NotificationBell />

        {/* --- MOBILE SIDEBAR TRIGGER --- */}
        <div className="md:hidden ml-2">
          <SidebarTrigger />
        </div>
      </div>
    </header>
  )
}
