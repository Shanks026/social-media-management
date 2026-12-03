import {
  ArrowLeft,
  Calendar,
  FileText,
  FolderOpen,
  LayoutGrid,
  ListTodo,
  Megaphone,
  PieChart,
  Receipt,
  Settings2,
} from 'lucide-react'
import { NavLink, useLocation } from 'react-router-dom'

import { useClientById, useInternalClient } from '@/api/clients'
import { usePermissions } from '@/api/usePermissions'
import StatusBadge from '@/components/StatusBadge'
import TierBadge from '@/components/TierBadge'
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'
import { clientSections } from '@/lib/clientRealm'
import { avatarTone } from '@/lib/avatarTone'
import { cn } from '@/lib/utils'

// clientSections() names icons as strings; this is the one place they resolve.
const ICONS = { PieChart, LayoutGrid, ListTodo, Megaphone, Calendar, FileText, Receipt, FolderOpen, Settings2 }

const initialsOf = (name) =>
  (name || 'CL')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2)

/**
 * Sidebar navigation inside a Client realm (ADR 0012): a way back, the
 * Client's identity, and its sections from `clientSections()`. Reads the
 * Client through the same query as the realm layout, so React Query shares
 * one fetch. `internal` is the agency's own realm under /myorganization; a
 * `/clients/:id/...` page of the Internal client (edit, a deliverable) shows
 * the same navigation.
 */
export function ClientNav({ clientId, internal = false }) {
  const { state, isMobile } = useSidebar()
  const { pathname } = useLocation()
  const permissions = usePermissions()
  const byId = useClientById(clientId, { enabled: !internal })
  const internalQuery = useInternalClient({ enabled: internal })
  const client = (internal ? internalQuery : byId).data
  const isCollapsed = state === 'collapsed' && !isMobile

  const isInternalClient = internal || !!client?.is_internal
  const base = isInternalClient ? '/myorganization' : `/clients/${clientId}`

  // The section the URL is in: a section path, or a page under the Client that
  // belongs to one (a Deliverable's detail to Deliverables, the edit page to Settings).
  let current = null
  if (pathname.startsWith(`${base}/`)) current = pathname.slice(base.length + 1).split('/')[0]
  else if (client && pathname.startsWith(`/clients/${client.id}/`)) {
    const seg = pathname.slice(`/clients/${client.id}/`.length).split('/')[0]
    current = seg === 'edit' ? 'settings' : seg
  }

  const groups = client ? clientSections(client, permissions) : []
  const tone = client ? avatarTone({ name: client.name }) : null

  return (
    <>
      <SidebarGroup className="py-1">
        <SidebarGroupContent>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild tooltip={isInternalClient ? 'Dashboard' : 'All clients'}>
                <NavLink to={isInternalClient ? '/dashboard' : '/clients'}>
                  <ArrowLeft className="size-4 shrink-0" />
                  {!isCollapsed && <span>{isInternalClient ? 'Dashboard' : 'All clients'}</span>}
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>

      {client && (
        <div className={cn('flex items-center gap-2.5 px-3 py-2', isCollapsed && 'justify-center px-0')}>
          <div
            className={cn(
              'flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md text-[10px] font-semibold',
              !client.logo_url && tone,
            )}
          >
            {client.logo_url ? (
              <img src={client.logo_url} alt={client.name} className="size-full object-cover" />
            ) : (
              initialsOf(client.name)
            )}
          </div>
          {!isCollapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium leading-tight text-foreground">{client.name}</p>
              <div className="mt-0.5 flex items-center gap-1.5">
                {!isInternalClient && <TierBadge tier={client.tier} />}
                {(client.status === 'PAUSED' || client.status === 'ARCHIVED') && (
                  <StatusBadge entity="client" status={client.status} />
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {groups.map((group) => (
        <SidebarGroup key={group.label} className="py-1">
          {!isCollapsed && (
            <SidebarGroupLabel className="h-7 text-xs font-medium text-muted-foreground/70">
              {group.label}
            </SidebarGroupLabel>
          )}
          <SidebarGroupContent>
            <SidebarMenu>
              {group.sections.map((section) => {
                const Icon = ICONS[section.icon]
                const count = section.countKey ? client[section.countKey] : null
                return (
                  <SidebarMenuItem key={section.value}>
                    <SidebarMenuButton asChild tooltip={section.label} isActive={current === section.value}>
                      <NavLink to={`${base}/${section.value}`}>
                        <Icon className="size-4 shrink-0" />
                        {!isCollapsed && <span>{section.label}</span>}
                      </NavLink>
                    </SidebarMenuButton>
                    {!!count && (
                      <SidebarMenuBadge className="font-normal text-muted-foreground/70">{count}</SidebarMenuBadge>
                    )}
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      ))}
    </>
  )
}
