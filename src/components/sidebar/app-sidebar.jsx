import { useEffect } from 'react'
import { AppSidebarHeader } from './nav-header'
import { useMatch } from 'react-router-dom'
import { ClientNav } from './client-nav'
import { NavMain } from './nav-main'
import { NavUser } from './nav-user'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  useSidebar,
} from '@/components/ui/sidebar'
import { Separator } from '../ui/separator'
import { SidebarSubCard } from './sidebar-sub-card'

export function AppSidebar({ user, agencySettings }) {
  const { isMobile, setOpen } = useSidebar()
  // Inside a Client realm (/clients/:id/...) the sidebar shows that Client's
  // sections; /clients/create is the create page, outside any realm.
  const realmMatch = useMatch('/clients/:clientId/*')
  const realmClientId = realmMatch?.params.clientId !== 'create' ? realmMatch?.params.clientId : null
  // The Internal client's realm; /myorganization itself is the setup page.
  const internalRealm = !!useMatch('/myorganization/:section')

  useEffect(() => {
    if (isMobile) {
      setOpen(true)
    }
  }, [isMobile, setOpen])

  return (
    <Sidebar
        className="bg-sidebar border-r flex flex-col overflow-x-hidden"
        collapsible="icon"
        variant="custom"
      >
        <AppSidebarHeader agencySettings={agencySettings} />
        <Separator />
        {/* Main Content Area: Takes up all available height */}
        <SidebarContent className="flex flex-col flex-1 min-h-0 overflow-x-hidden">
          {internalRealm ? (
            <ClientNav internal />
          ) : realmClientId ? (
            <ClientNav clientId={realmClientId} />
          ) : (
            <NavMain />
          )}

          {/* This is the magic part: flex-1 makes this grow to push settings down */}
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          </div>

          <div className="flex flex-col gap-0 overflow-hidden">
            <SidebarSubCard />
          </div>
        </SidebarContent>

        <Separator />
        <SidebarFooter className="shrink-0 px-2 py-1.5">
          <NavUser user={user} />
        </SidebarFooter>
      </Sidebar>
  )
}
