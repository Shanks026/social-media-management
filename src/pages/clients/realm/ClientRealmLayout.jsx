import { useEffect, useState } from 'react'
import { Navigate, Outlet, useNavigate, useParams } from 'react-router-dom'
import { ChevronDown, CircleDollarSign, FileText, Plus } from 'lucide-react'

import { useClientById, useInternalClient } from '@/api/clients'
import { usePermissions } from '@/api/usePermissions'
import { useHeader } from '@/components/misc/header-context'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { InvoiceDialog } from '@/components/invoices/InvoiceDialog'
import { AddTransactionDialog } from '@/pages/finance/AddTransactionDialog'
import CreateDraftPost from '@/pages/posts/DraftPostForm'
import NotFound from '@/pages/NotFound'
import { clientSections } from '@/lib/clientRealm'

/**
 * The Client realm (ADR 0012): loads the Client once and hands it, with the
 * realm's base path, to the section pages through the outlet context. The
 * realm sidebar reads the same Client through the same query.
 *
 * Two mounts: `/clients/:clientId/*` for a Client, and, with `internal`,
 * `/myorganization/:section` for the Internal client (the agency itself).
 * The layout also owns the Quick Actions header menu and its dialogs, so they
 * work from any section.
 */
export default function ClientRealmLayout({ internal = false }) {
  const { clientId, section } = useParams()
  const navigate = useNavigate()
  const { setHeader } = useHeader()
  const permissions = usePermissions()
  const { finance } = permissions

  const byId = useClientById(clientId, { enabled: !internal })
  const internalQuery = useInternalClient({ enabled: internal })
  const { data: client, isLoading, error } = internal ? internalQuery : byId

  const [createPostOpen, setCreatePostOpen] = useState(false)
  const [createInvoiceOpen, setCreateInvoiceOpen] = useState(false)
  const [createTransactionOpen, setCreateTransactionOpen] = useState(false)
  const [invoicePrefill, setInvoicePrefill] = useState(null)

  const basePath = internal ? '/myorganization' : `/clients/${clientId}`
  const isInternalClient = !!client?.is_internal
  const sectionLabel = client
    ? clientSections(client, permissions)
        .flatMap((g) => g.sections)
        .find((s) => s.value === section)?.label
    : null

  useEffect(() => {
    if (!client) return
    setHeader({
      title: client.name,
      breadcrumbs: [
        internal
          ? { label: 'My Organization', href: `${basePath}/overview` }
          : { label: 'Clients', href: '/clients' },
        ...(internal ? [] : [{ label: client.name, href: `${basePath}/overview` }]),
        ...(sectionLabel ? [{ label: sectionLabel }] : []),
      ],
      actions: (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="sm" className="h-7 gap-1.5 shrink-0">
              Quick Actions
              <ChevronDown className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={() => setCreatePostOpen(true)}>
              <Plus className="size-3.5" />
              New Post
            </DropdownMenuItem>
            {finance && (
              <DropdownMenuItem onClick={() => setCreateTransactionOpen(true)}>
                <CircleDollarSign className="size-3.5" />
                Record Transaction
              </DropdownMenuItem>
            )}
            {!isInternalClient && finance && (
              <DropdownMenuItem onClick={() => setCreateInvoiceOpen(true)}>
                <FileText className="size-3.5" />
                Create Invoice
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    })
    // Leaving the realm must not leave its Quick Actions in the top bar.
    return () => setHeader((h) => ({ ...h, actions: null }))
  }, [client, internal, basePath, sectionLabel, finance, isInternalClient, setHeader])

  if (isLoading) {
    return <div className="p-8 animate-pulse text-muted-foreground">Loading client...</div>
  }
  // The Internal client may not exist yet: the setup page lives at /myorganization.
  if (internal && !client) return <Navigate to="/myorganization" replace />
  // A Client that does not exist, or that RLS hides, comes back as an error.
  if (error || !client) return <NotFound />
  // The Internal client has one realm, under its own base path.
  if (!internal && client.is_internal) {
    return <Navigate to={`/myorganization/${section ?? 'overview'}`} replace />
  }

  return (
    <div className="min-h-full bg-background selection:bg-primary/10">
      <div className="px-6 pt-6 pb-16 space-y-5 max-w-[1400px] mx-auto animate-page-fade-in">
        <Outlet context={{ client, basePath }} />
      </div>

      <CreateDraftPost clientId={client.id} open={createPostOpen} onOpenChange={setCreatePostOpen} />
      <InvoiceDialog
        preselectedClientId={invoicePrefill?.clientId || client.id}
        open={createInvoiceOpen}
        onOpenChange={(val) => {
          setCreateInvoiceOpen(val)
          if (!val) setInvoicePrefill(null)
        }}
        prefill={invoicePrefill}
        onSuccess={() => navigate(`${basePath}/billing`)}
      />
      <AddTransactionDialog
        open={createTransactionOpen}
        onOpenChange={setCreateTransactionOpen}
        defaultClientId={client.id}
        onCreateInvoice={(prefill) => {
          setInvoicePrefill(prefill)
          setCreateInvoiceOpen(true)
        }}
      />
    </div>
  )
}
