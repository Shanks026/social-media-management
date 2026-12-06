import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useHeader } from '../components/misc/header-context'
import { User, Building2, FileText, AlertTriangle, ListChecks, SlidersHorizontal, Lock } from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PageHeader } from '@/components/ui/page-header'
import { useAuth } from '@/context/AuthContext'
import { usePermissions } from '@/api/usePermissions'
import { useSubscription } from '@/api/useSubscription'

import ProfileSettings from './settings/ProfileSettings'
import AgencySettings from './settings/AgencySettings'
import InvoiceSettings from './settings/InvoiceSettings'
import DangerZone from './settings/DangerZone'
import VocabularyListsSettings from './settings/VocabularyListsSettings'
import CustomFieldsSettings from './settings/CustomFieldsSettings'

const VALID_TABS = ['profile', 'agency', 'lists', 'fields', 'invoice', 'danger']

export default function Settings() {
  const { setHeader } = useHeader()
  const { user, workspaceUserId } = useAuth()
  const { isAdmin } = usePermissions()
  // Fields stays open to read; below Velocity its tab shows a lock (#317).
  const { data: sub } = useSubscription()
  const fieldsLocked = !!sub && !sub.custom_fields
  const isOwner = !!user?.id && user.id === workspaceUserId
  const [searchParams, setSearchParams] = useSearchParams()

  // Agency (workspace) settings: owner edits, admin view-only, member no access.
  // Invoice signatory: owner-only (also DB-enforced via trigger).
  // Lists (Vocabularies): everyone reads them; Owner/Admin edit (#303).
  // Fields (Custom fields): everyone reads them; Owner/Admin define (#319).
  const requested = searchParams.get('tab')
  const canSeeTab = (t) =>
    t === 'agency' ? isAdmin : t === 'invoice' || t === 'danger' ? isOwner : true
  const tab =
    VALID_TABS.includes(requested) && canSeeTab(requested) ? requested : 'profile'

  useEffect(() => {
    setHeader({
      title: 'Settings',
      breadcrumbs: [
        { label: 'Settings', href: '/settings' },
        { label: 'General' },
      ],
    })
  }, [setHeader])

  function handleTabChange(value) {
    setSearchParams({ tab: value }, { replace: true })
  }

  return (
    <div className="h-full bg-background overflow-y-auto overflow-x-hidden selection:bg-primary/10 [scrollbar-gutter:stable]">
      <div className="overflow-hidden">
        <div className="px-6 pt-6 pb-16 space-y-4 max-w-[1400px] mx-auto animate-in fade-in duration-700 fill-mode-both">
          {/* PAGE HEADER */}
          <PageHeader
            title="General"
            subtitle="Manage your profile and agency workspace."
          />

          <Tabs
            value={tab}
            onValueChange={handleTabChange}
            className="space-y-4"
          >
            <TabsList variant="underline">
              {[
                { value: 'profile', icon: User, label: 'Profile' },
                ...(isAdmin ? [{ value: 'agency', icon: Building2, label: 'Agency' }] : []),
                { value: 'lists', icon: ListChecks, label: 'Lists' },
                { value: 'fields', icon: SlidersHorizontal, label: 'Fields', locked: fieldsLocked },
                ...(isOwner ? [{ value: 'invoice', icon: FileText, label: 'Invoice' }] : []),
                ...(isOwner
                  ? [{ value: 'danger', icon: AlertTriangle, label: 'Danger Zone' }]
                  : []),
              ].map((tab) => (
                <TabsTrigger
                  key={tab.value}
                  value={tab.value}
                >
                  <tab.icon className="size-3.5" />
                  {tab.label}
                  {tab.locked && <Lock className="size-3 text-muted-foreground" aria-label="Available on Velocity & Quantum" />}
                </TabsTrigger>
              ))}
            </TabsList>

            <TabsContent
              value="profile"
              className="focus-visible:outline-none"
            >
              <ProfileSettings />
            </TabsContent>

            {isAdmin && (
              <TabsContent
                value="agency"
                className="focus-visible:outline-none"
              >
                {!isOwner && (
                  <p className="mb-4 text-sm text-muted-foreground rounded-md border border-border/60 bg-muted/40 px-3 py-2">
                    View only — workspace settings can be edited by the owner.
                  </p>
                )}
                {/* Admin view-only: disable all form controls; owner edits freely. */}
                <fieldset disabled={!isOwner} className="min-w-0 border-0 p-0 m-0 disabled:opacity-100">
                  <AgencySettings />
                </fieldset>
              </TabsContent>
            )}

            <TabsContent
              value="lists"
              className="focus-visible:outline-none"
            >
              <VocabularyListsSettings />
            </TabsContent>

            <TabsContent
              value="fields"
              className="focus-visible:outline-none"
            >
              <CustomFieldsSettings />
            </TabsContent>

            {isOwner && (
              <TabsContent
                value="invoice"
                className="focus-visible:outline-none"
              >
                <InvoiceSettings />
              </TabsContent>
            )}

            {isOwner && (
              <TabsContent
                value="danger"
                className="focus-visible:outline-none"
              >
                <DangerZone />
              </TabsContent>
            )}

          </Tabs>
        </div>
      </div>
    </div>
  )
}
