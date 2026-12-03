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

import { useClientById } from '@/api/clients'
import { usePermissions } from '@/api/usePermissions'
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

// clientSections() names icons as strings; this is the one place they resolve.
const ICONS = { PieChart, LayoutGrid, ListTodo, Megaphone, Calendar, FileText, Receipt, FolderOpen, Settings2 }

/**
 * Sidebar navigation inside a Client realm (ADR 0012): a way back, the Client,
 * and its sections from `clientSections()`. Reads the Client through the same
 * query as the realm layout, so React Query shares one fetch.
 */
export function ClientNav({ clientId }) {
  const { state, isMobile } = useSidebar()
  const { pathname } = useLocation()
  const permissions = usePermissions()
  const { data: client } = useClientById(clientId)
  const isCollapsed = state === 'collapsed' && !isMobile

  const base = `/clients/${clientId}`
  // The Deliverable detail page belongs to Deliverables, the edit page to Settings.
  const isActive = (value) =>
    pathname === `${base}/${value}` ||
    pathname.startsWith(`${base}/${value}/`) ||
    (value === 'settings' && pathname === `${base}/edit`)

  const groups = client ? clientSections(client, permissions) : []

  return (
    <>
      <SidebarGroup className="py-1">
        <SidebarGroupContent>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild tooltip="All clients">
                <NavLink to="/clients">
                  <ArrowLeft className="size-4 shrink-0" />
                  {!isCollapsed && <span>All clients</span>}
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>

      {client && !isCollapsed && (
        <div className="px-4 pb-1 pt-2 text-sm font-medium text-foreground truncate">{client.name}</div>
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
                    <SidebarMenuButton asChild tooltip={section.label} isActive={isActive(section.value)}>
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
