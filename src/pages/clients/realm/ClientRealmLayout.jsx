import { useEffect, useState } from 'react'
import { Outlet, useNavigate, useParams } from 'react-router-dom'
import { ChevronDown, CircleDollarSign, FileText, Plus } from 'lucide-react'

import { useClientById } from '@/api/clients'
import { usePermissions } from '@/api/usePermissions'
import { useHeader } from '@/components/misc/header-context'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import TierBadge from '@/components/TierBadge'
import { InvoiceDialog } from '@/components/invoices/InvoiceDialog'
import { AddTransactionDialog } from '@/pages/finance/AddTransactionDialog'
import CreateDraftPost from '@/pages/posts/DraftPostForm'
import NotFound from '@/pages/NotFound'
import IndustryBadge from '../IndustryBadge'
import ClientMetricsRow from '../ClientMetricsRow'

/**
 * The Client realm (ADR 0012): loads the Client once for `/clients/:clientId/*`
 * and hands it to the section pages through the outlet context. The realm
 * sidebar reads the same Client through the same query.
 *
 * The identity header and Quick Actions below are carried over from the old
 * profile page until realm tickets 04 and 05 replace them.
 */
export default function ClientRealmLayout() {
  const { clientId } = useParams()
  const navigate = useNavigate()
  const { setHeader } = useHeader()
  const { finance } = usePermissions()
  const { data: client, isLoading, error } = useClientById(clientId)

  const [createPostOpen, setCreatePostOpen] = useState(false)
  const [createInvoiceOpen, setCreateInvoiceOpen] = useState(false)
  const [createTransactionOpen, setCreateTransactionOpen] = useState(false)
  const [invoicePrefill, setInvoicePrefill] = useState(null)

  useEffect(() => {
    if (client) {
      setHeader({
        title: client.name,
        breadcrumbs: [{ label: 'Clients', href: '/clients' }, { label: client.name }],
      })
    }
  }, [client, setHeader])

  if (isLoading) {
    return <div className="p-8 animate-pulse text-muted-foreground">Loading client...</div>
  }
  // A Client that does not exist, or that RLS hides, comes back as an error.
  if (error || !client) return <NotFound />

  const initials = client.name
    ? client.name
        .split(' ')
        .map((n) => n[0])
        .join('')
        .toUpperCase()
        .slice(0, 2)
    : 'CL'

  return (
    <div className="min-h-full bg-background selection:bg-primary/10">
      <div className="px-8 pt-6 pb-10 space-y-6 max-w-350 mx-auto animate-in fade-in duration-700">
        <div className="flex items-center gap-6">
          <div className="h-16 w-16 shrink-0 rounded-2xl bg-muted/20 border border-border/40 flex items-center justify-center overflow-hidden shadow-sm">
            {client.logo_url ? (
              <img src={client.logo_url} alt={client.name} className="h-full w-full object-cover" />
            ) : (
              <div className="h-full w-full flex items-center justify-center bg-muted text-muted-foreground/60 font-bold text-xl tracking-tighter">
                {initials}
              </div>
            )}
          </div>

          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex items-center gap-1">
              <h1 className="text-2xl font-medium tracking-tight text-foreground truncate bricolage">
                {client.name}
              </h1>
              <TierBadge tier={client.tier} />
            </div>
            <div className="flex items-center gap-3">
              <IndustryBadge industryValue={client.industry} />
              <ClientMetricsRow client={client} section="financials" className="" />
            </div>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" size="sm" className="h-8 gap-1.5 shrink-0">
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
              {!client.is_internal && finance && (
                <DropdownMenuItem onClick={() => setCreateInvoiceOpen(true)}>
                  <FileText className="size-3.5" />
                  Create Invoice
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <Outlet context={{ client }} />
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
        onSuccess={() => navigate(`/clients/${client.id}/billing`)}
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
