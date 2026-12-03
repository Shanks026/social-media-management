import { initials } from '@/lib/format'
import { useSubscription } from '@/api/useSubscription'
import {
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar'
import { Skeleton } from '@/components/ui/skeleton'
import { useNavigate } from 'react-router-dom'

// Application Defaults
const APP_NAME = 'Tercero'
const APP_TAGLINE = 'Development'
const DEFAULT_ICON = '/TerceroIcon.svg'

export function AppSidebarHeader({ agencySettings }) {
  const { state, isMobile } = useSidebar()
  const { data: sub, isLoading } = useSubscription()
  const navigate = useNavigate()

  const isCollapsed = state === 'collapsed' && !isMobile

  const name =
    agencySettings?.name ||
    agencySettings?.agency_name ||
    sub?.agency_name ||
    APP_NAME
  const logo = agencySettings?.logo_url || sub?.logo_url
  const horizontalLogo = agencySettings?.logo_horizontal_url || sub?.logo_horizontal_url
  const basePlan = agencySettings?.tier || sub?.plan_name || APP_TAGLINE
  const plan = sub?.is_trial
    ? sub.trial_phase === 'grace'
      ? 'Trial · Grace Period'
      : sub.trial_phase === 'expired'
        ? 'Trial · expired'
        : `Trial · ${sub.trial_days_remaining}d left`
    : sub?.sub_phase === 'grace'
      ? `${basePlan} · Grace Period`
      : sub?.sub_phase === 'critical' || sub?.sub_phase === 'warning'
        ? `${basePlan} · ${sub.sub_days_remaining}d left`
        : basePlan

  // Use the feature flag — not the name — to decide if agency branding is shown
  const showAgencyBranding = sub?.branding_agency_sidebar ?? false
  // Whether the user has actually uploaded any logo (regardless of feature flag)
  const hasAgencyLogo = !!(logo || horizontalLogo)
  // Show Tercero default when: Ignite (flag off) OR Velocity/Quantum with no logo uploaded yet
  const showTerceroDefault = !showAgencyBranding || !hasAgencyLogo
  const isBrandingComplete = !!(showAgencyBranding && name && (logo || horizontalLogo) && plan && name !== APP_NAME)

  return (
    <SidebarHeader className="h-12 justify-center p-0 px-2">
      <SidebarMenu>
        <SidebarMenuItem className="flex items-center">
          <SidebarMenuButton
            size="default"
            className={`h-auto py-1 hover:bg-transparent cursor-pointer group ${
              isCollapsed ? 'justify-center p-0 w-full' : 'min-w-0 flex-1 w-auto justify-start'
            }`}
            onClick={() => navigate('/dashboard')}
          >
            {/* LOGO SECTION */}
            <div
              className={`flex shrink-0 items-center justify-center overflow-hidden rounded-lg ${
                showTerceroDefault
                  ? isCollapsed
                    ? 'size-7'
                    : 'h-6 w-auto justify-start! overflow-visible! px-0.5'
                  : isCollapsed || !horizontalLogo
                    ? 'size-8 bg-background'
                    : 'h-8 w-auto max-w-40'
              }`}
            >
              {isLoading ? (
                <Skeleton className="size-full rounded-lg" />
              ) : showTerceroDefault ? (
                // No agency logo configured (any tier): the Tercero mark (dark-mode aware via
                // a bg-foreground mask) and, when expanded, the name as an editorial wordmark.
                <>
                  {isCollapsed && (
                    <div
                      className="size-5 shrink-0 bg-foreground"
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
                  )}
                  {!isCollapsed && (
                    <span className="font-editorial text-[21px] leading-none text-foreground">
                      Tercero
                    </span>
                  )}
                </>
              ) : isCollapsed || !horizontalLogo ? (
                // Collapsed OR No Horizontal Logo -> Show Square logo/Initials
                logo ? (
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
                ) : (
                  <div className="flex size-full items-center justify-center bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 rounded-lg">
                    <span className="text-[10px] font-black uppercase tracking-tighter">
                      {initials(name || APP_NAME)}
                    </span>
                  </div>
                )
              ) : (
                // Expanded WITH Horizontal Logo -> Display just the horizontal logo
                <img
                  src={horizontalLogo}
                  alt={name}
                  className="h-full w-auto object-contain"
                />
              )}
            </div>

            {/* IDENTITY TEXT — only rendered when expanded, non-Tercero branding, AND horizontal logo is NOT available */}
            {!isCollapsed && !showTerceroDefault && !horizontalLogo && (
              <div className="flex flex-col text-left overflow-hidden ml-2">
                {isLoading ? (
                  <div className="space-y-2 w-24">
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-2 w-16" />
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5 overflow-hidden">
                      <span className="text-sm font-semibold text-foreground truncate tracking-tight">
                        {name}
                      </span>
                      {isBrandingComplete && (
                        <img
                          src="/verify.png"
                          alt="Verified"
                          className="size-3.5 shrink-0"
                        />
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground truncate">
                      {plan}
                    </span>
                  </>
                )}
              </div>
            )}
          </SidebarMenuButton>

          {/* The collapse toggle sits at the sidebar header's right edge; once the
              sidebar is collapsed the app header carries it instead. */}
          {!isCollapsed && !isMobile && (
            <SidebarTrigger className="ml-1 size-7 shrink-0 text-muted-foreground hover:text-foreground" />
          )}
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarHeader>
  )
}
