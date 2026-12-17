import { useState, useRef } from 'react'
import { useAuth } from '@/context/AuthContext'
import { usePermissions } from '@/api/usePermissions'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { format } from 'date-fns'

// API
import { useInternalClient } from '@/api/clients'
import { useVocabularies } from '@/api/vocabularies'
import {
  useActivateInternalWorkspace,
  useSaveAgencyLogo,
  useSaveHorizontalLogo,
  uploadBrandingAsset,
} from '@/api/agency'
import OnboardingPage from '@/pages/onboarding/Onboarding'

// UI
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ClientLogo } from '@/components/ClientLogo'
import { SettingsCard, SettingsGroup, SettingsRow } from '@/components/settings/SettingsSection'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'

// Icons
import {
  Mail,
  CalendarDays,
  Loader2,
  ArrowRight,
  Building2,
  Zap,
  Globe,
  Phone,
  ShieldCheck,
  ExternalLink,
  Pencil,
  Tag,
  Upload,
  Layers,
} from 'lucide-react'

import { platformById, platformLogo } from '@/lib/domain/platforms'
import HorizontalLogoCropDialog from '@/components/HorizontalLogoCropDialog'
import WorkspaceMoneySettings from './WorkspaceMoneySettings'

/**
 * Settings window → Agency. The window passes the shell's agency row and its
 * refresher (`agencySettings`, `refreshAgency`), since it sits outside the
 * route outlet. Three states: the Internal workspace exists (logos, details,
 * currency, platforms); the brand is set but the workspace isn't created; nothing yet.
 */
export default function AgencySettings({ agencySettings, refreshAgency }) {
  const { user } = useAuth()
  const { canEditWorkspace } = usePermissions()
  // The agency hooks refresh the subscription row and the internal client.
  const { mutateAsync: activateInternalWorkspace } = useActivateInternalWorkspace()
  const { mutateAsync: saveAgencyLogo } = useSaveAgencyLogo()
  const { mutateAsync: saveHorizontalLogo } = useSaveHorizontalLogo()
  const navigate = useNavigate()

  // Setup & activation state
  const [isActivating, setIsActivating] = useState(false)
  const [isSetupModalOpen, setIsSetupModalOpen] = useState(false)
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false)

  // Agency logo editing
  const [agencyLogoUrl, setAgencyLogoUrl] = useState(null) // null = not editing
  const [isUploadingLogo, setIsUploadingLogo] = useState(false)
  const [isSavingAgency, setIsSavingAgency] = useState(false)
  const logoInputRef = useRef(null)

  // Horizontal logo editing
  const [horizontalLogoUrl, setHorizontalLogoUrl] = useState(null) // null = not editing (pending upload)
  const [savedHorizontalLogoUrl, setSavedHorizontalLogoUrl] = useState(
    () => agencySettings?.logo_horizontal_url || '',
  )
  const [isUploadingHorizontalLogo, setIsUploadingHorizontalLogo] = useState(false)
  const [isSavingHorizontalLogo, setIsSavingHorizontalLogo] = useState(false)
  const horizontalLogoInputRef = useRef(null)

  const [cropSrc, setCropSrc] = useState(null) // local objectURL for the crop modal
  const [isCropOpen, setIsCropOpen] = useState(false) // controls crop dialog visibility

  const { data: internalClient, isLoading: isClientLoading } = useInternalClient()
  const { data: vocabularies } = useVocabularies()
  // Records store the industry's Key; show its Label.
  const industryLabel = (key) => vocabularies?.label('industry', key) || key || 'Internal'

  // ── Handlers ──

  // Editing agency identity is owner-only — admins are view-only on workspace
  // settings (documentation/features/rbac-team-roles.md), so they never get the
  // setup wizard.
  const handleOpenSetup = () => {
    if (!canEditWorkspace) return
    setIsSetupModalOpen(true)
  }

  const handleOneClickActivation = async () => {
    setIsConfirmModalOpen(false)
    setIsActivating(true)
    try {
      await activateInternalWorkspace(agencySettings)
      if (refreshAgency) await refreshAgency()
      toast.success('Internal workspace activated.')
    } catch {
      toast.error('Activation failed.')
    } finally {
      setIsActivating(false)
    }
  }

  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    try {
      setIsUploadingLogo(true)
      const publicUrl = await uploadBrandingAsset(file, 'branding')
      setAgencyLogoUrl(publicUrl)
      toast.success('Logo uploaded. Save to apply it.')
    } catch (error) {
      console.error(error)
      toast.error(error?.key ? error.message : 'Failed to upload logo')
    } finally {
      setIsUploadingLogo(false)
    }
  }

  const handleSaveAgencyLogo = async () => {
    if (agencyLogoUrl === null || !internalClient) return
    setIsSavingAgency(true)
    try {
      // Updates the internal client and the subscription row, then removes
      // the replaced file
      await saveAgencyLogo({
        internalClientId: internalClient.id,
        logoUrl: agencyLogoUrl,
        previousUrl: internalClient.logo_url,
      })
      if (refreshAgency) await refreshAgency()
      setAgencyLogoUrl(null)
      toast.success('Agency logo updated')
    } catch {
      toast.error('Failed to save logo.')
    } finally {
      setIsSavingAgency(false)
    }
  }

  const handleHorizontalLogoUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    // Revoke any previous objectURL to avoid memory leaks
    if (cropSrc) URL.revokeObjectURL(cropSrc)
    const objectUrl = URL.createObjectURL(file)
    setCropSrc(objectUrl)
    setIsCropOpen(true)
    // Reset the input so the same file can be re-selected
    e.target.value = ''
  }

  const handleCropApplied = async (blob) => {
    setIsUploadingHorizontalLogo(true)
    try {
      const publicUrl = await uploadBrandingAsset(blob, 'branding', 'png')
      setHorizontalLogoUrl(publicUrl)
      toast.success('Horizontal logo cropped. Save to apply it.')
    } finally {
      setIsUploadingHorizontalLogo(false)
      // objectURL cleanup happens in handleCropDialogOpenChange when dialog closes,
      // so a failed upload doesn't wipe the image from the still-open dialog
    }
  }

  const handleCropDialogOpenChange = (open) => {
    setIsCropOpen(open)
    if (!open) {
      // Revoke the objectURL only once the dialog is fully closed
      if (cropSrc) URL.revokeObjectURL(cropSrc)
      setCropSrc(null)
    }
  }

  const handleSaveHorizontalLogo = async () => {
    if (horizontalLogoUrl === null) return
    setIsSavingHorizontalLogo(true)
    try {
      const dbUrl = horizontalLogoUrl === '' ? null : horizontalLogoUrl
      // Removes the replaced file too
      await saveHorizontalLogo({ logoUrl: horizontalLogoUrl, previousUrl: savedHorizontalLogoUrl })

      // Pin the display URL locally before nulling so the preview doesn't flicker
      // while agencySettings refetches in the background
      setSavedHorizontalLogoUrl(dbUrl || '')
      setHorizontalLogoUrl(null)
      if (refreshAgency) refreshAgency()
      toast.success('Horizontal logo updated')
    } catch {
      toast.error('Failed to save horizontal logo.')
    } finally {
      setIsSavingHorizontalLogo(false)
    }
  }

  // ── Setup wizard ──
  if (isSetupModalOpen) {
    return (
      <OnboardingPage
        user={user}
        includeActivation={false}
        onComplete={async () => {
          if (refreshAgency) await refreshAgency()
          setIsSetupModalOpen(false)
        }}
        onSkip={() => setIsSetupModalOpen(false)}
      />
    )
  }

  // ── Loading ──
  if (isClientLoading || isActivating) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </div>
    )
  }

  // The horizontal logo is editable in both states that have a brand.
  const horizontalLogo = (fallback = '') => {
    const url = horizontalLogoUrl !== null ? horizontalLogoUrl : savedHorizontalLogoUrl || fallback
    return (
      <LogoRow
        label="Horizontal logo"
        description="On invoices, proposals and documents."
        preview={
          <div className="flex h-12 w-36 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted/30">
            {url ? (
              <img src={url} alt="Horizontal logo" className="max-h-10 max-w-32 object-contain" />
            ) : (
              <Layers className="size-4 text-muted-foreground" />
            )}
          </div>
        }
        hasImage={!!url}
        uploading={isUploadingHorizontalLogo}
        pending={horizontalLogoUrl !== null}
        saving={isSavingHorizontalLogo}
        saveLabel={horizontalLogoUrl === '' ? 'Save removal' : 'Save'}
        onUpload={() => horizontalLogoInputRef.current?.click()}
        onRemove={() => setHorizontalLogoUrl('')}
        onCancel={() => setHorizontalLogoUrl(null)}
        onSave={handleSaveHorizontalLogo}
        input={
          <input
            ref={horizontalLogoInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleHorizontalLogoUpload}
            disabled={isUploadingHorizontalLogo}
          />
        }
      />
    )
  }

  const cropDialog = (
    <HorizontalLogoCropDialog
      open={isCropOpen}
      onOpenChange={handleCropDialogOpenChange}
      imageSrc={cropSrc || ''}
      onCropComplete={handleCropApplied}
    />
  )

  // ── Workspace exists: logos, details, platforms ──
  if (internalClient) {
    const displayLogoUrl = agencyLogoUrl !== null ? agencyLogoUrl : internalClient.logo_url

    return (
      <div className="space-y-8">
        <SettingsGroup title="Logos">
          <SettingsCard>
            <LogoRow
              label="Square logo"
              description="In the sidebar, avatars and client-facing links."
              preview={
                <ClientLogo
                  client={{ ...internalClient, logo_url: displayLogoUrl }}
                  size="size-12"
                  className="rounded-md border"
                />
              }
              hasImage={!!displayLogoUrl}
              uploading={isUploadingLogo}
              pending={agencyLogoUrl !== null}
              saving={isSavingAgency}
              saveLabel="Save"
              onUpload={() => logoInputRef.current?.click()}
              onCancel={() => setAgencyLogoUrl(null)}
              onSave={handleSaveAgencyLogo}
              input={
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleLogoUpload}
                  disabled={isUploadingLogo}
                />
              }
            />
            {horizontalLogo()}
          </SettingsCard>
          {cropDialog}
        </SettingsGroup>

        <SettingsGroup
          title="Details"
          action={
            canEditWorkspace && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-[13px]"
                onClick={() => navigate(`/clients/${internalClient.id}/edit`)}
              >
                <Pencil className="size-3.5" />
                Edit details
              </Button>
            )
          }
        >
          <SettingsCard>
            <SettingsRow icon={Building2} label="Name">
              <span>{internalClient.name}</span>
            </SettingsRow>
            <SettingsRow icon={Tag} label="Industry">
              <span className="text-muted-foreground">{industryLabel(internalClient.industry)}</span>
            </SettingsRow>
            <SettingsRow icon={ShieldCheck} label="Status">
              <Badge size="sm" tone={internalClient.status === 'ACTIVE' ? 'green' : 'amber'} dot>
                {internalClient.status === 'ACTIVE' ? 'Active' : 'Paused'}
              </Badge>
            </SettingsRow>
            <ContactRows record={internalClient} />
          </SettingsCard>
        </SettingsGroup>

        <WorkspaceMoneySettings />

        <PlatformsGroup platforms={internalClient.platforms || []} />
      </div>
    )
  }

  // ── Brand set, workspace not created ──
  if (agencySettings?.agency_name) {
    return (
      <>
        <div className="space-y-8">
          <div className="flex flex-col gap-3 rounded-lg border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <Zap className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
              <div>
                <p className="text-[13px] font-medium text-foreground">Workspace not created yet</p>
                <p className="text-[13px] text-muted-foreground">
                  Create your agency&apos;s own workspace to run its content like a Client&apos;s.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {canEditWorkspace && (
                <Button variant="ghost" size="sm" className="h-8 text-[13px]" onClick={handleOpenSetup}>
                  Reconfigure
                </Button>
              )}
              <Button
                size="sm"
                className="h-8 text-[13px]"
                disabled={isActivating}
                onClick={() => setIsConfirmModalOpen(true)}
              >
                {isActivating ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowRight className="size-3.5" />}
                Create workspace
              </Button>
            </div>
          </div>

          <SettingsGroup title="Logos">
            <SettingsCard>
              <SettingsRow label="Square logo" description="Change it with Edit details.">
                <ClientLogo
                  client={{ name: agencySettings.agency_name, logo_url: agencySettings.logo_url }}
                  size="size-12"
                  className="rounded-md border"
                />
              </SettingsRow>
              {horizontalLogo(agencySettings.logo_horizontal_url || '')}
            </SettingsCard>
            {cropDialog}
          </SettingsGroup>

          <SettingsGroup
            title="Details"
            action={
              canEditWorkspace && (
                <Button variant="outline" size="sm" className="h-8 text-[13px]" onClick={handleOpenSetup}>
                  <Pencil className="size-3.5" />
                  Edit details
                </Button>
              )
            }
          >
            <SettingsCard>
              <SettingsRow icon={Building2} label="Name">
                <span>{agencySettings.agency_name}</span>
              </SettingsRow>
              <SettingsRow icon={Tag} label="Industry">
                <span className="text-muted-foreground">{industryLabel(agencySettings.industry)}</span>
              </SettingsRow>
              <ContactRows record={agencySettings} />
            </SettingsCard>
          </SettingsGroup>

          <WorkspaceMoneySettings />

          <PlatformsGroup platforms={agencySettings.platforms || []} />
        </div>

        <ActivationDialog
          open={isConfirmModalOpen}
          onOpenChange={setIsConfirmModalOpen}
          agencyName={agencySettings.agency_name}
          onActivate={handleOneClickActivation}
        />
      </>
    )
  }

  // ── Nothing set up ──
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-8 py-12 text-center">
      <span className="text-4xl">🚀</span>
      <div className="space-y-1">
        <p className="text-[13px] font-semibold text-foreground">Set up your agency</p>
        <p className="mx-auto max-w-sm text-[13px] text-muted-foreground">
          {canEditWorkspace
            ? 'Four quick steps: branding, contact details, invoice signatory and platforms. Your agency workspace is created at the same time.'
            : 'The workspace owner needs to finish agency setup first.'}
        </p>
      </div>
      {canEditWorkspace && (
        <Button size="sm" className="h-8 text-[13px]" onClick={handleOpenSetup}>
          Get started <ArrowRight className="size-3.5" />
        </Button>
      )}
    </div>
  )
}

// ─── Sub-components ───

/** A logo row: preview on the left, upload / remove, then save once changed. */
function LogoRow({
  label,
  description,
  preview,
  hasImage,
  uploading,
  pending,
  saving,
  saveLabel,
  onUpload,
  onRemove,
  onCancel,
  onSave,
  input,
}) {
  return (
    <div className="flex flex-wrap items-center gap-4 px-4 py-3">
      {preview}
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium text-foreground">{label}</p>
        <p className="text-[13px] text-muted-foreground">{description}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {pending ? (
          <>
            <Button variant="ghost" size="sm" className="h-8 text-[13px]" onClick={onCancel} disabled={saving}>
              Cancel
            </Button>
            <Button size="sm" className="h-8 text-[13px]" onClick={onSave} disabled={saving}>
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              {saveLabel}
            </Button>
          </>
        ) : (
          <>
            {hasImage && onRemove && (
              <Button variant="ghost" size="sm" className="h-8 text-[13px] text-muted-foreground" onClick={onRemove}>
                Remove
              </Button>
            )}
            <Button variant="outline" size="sm" className="h-8 text-[13px]" onClick={onUpload} disabled={uploading}>
              {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
              {hasImage ? 'Replace' : 'Upload'}
            </Button>
          </>
        )}
      </div>
      {input}
    </div>
  )
}

/** Email, phone, website and created date, shared by both brand states. */
function ContactRows({ record }) {
  const site = record.website
  return (
    <>
      <SettingsRow icon={Mail} label="Email">
        <span className="text-muted-foreground">{record.email}</span>
      </SettingsRow>
      <SettingsRow icon={Phone} label="Phone">
        <span className="text-muted-foreground">{record.mobile_number}</span>
      </SettingsRow>
      {'website' in record && (
        <SettingsRow icon={Globe} label="Website">
          {site && (
            <a
              href={site.startsWith('http') ? site : `https://${site}`}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex max-w-56 items-center gap-1 text-muted-foreground hover:text-foreground"
            >
              <span className="truncate">{site.replace(/(^\w+:|^)\/\//, '')}</span>
              <ExternalLink className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
            </a>
          )}
        </SettingsRow>
      )}
      <SettingsRow icon={CalendarDays} label="Created">
        <span className="text-muted-foreground">
          {record.created_at ? format(new Date(record.created_at), 'd MMM yyyy') : null}
        </span>
      </SettingsRow>
    </>
  )
}

function PlatformsGroup({ platforms }) {
  const known = platforms.map(platformById).filter(Boolean)
  return (
    <SettingsGroup title="Platforms" description="The social platforms your agency publishes to.">
      {known.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {known.map((platform) => (
            <span
              key={platform.id}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border bg-card px-2 text-[13px]"
            >
              <img src={platformLogo(platform.id)} alt="" className="size-3.5 object-contain" />
              {platform.label}
            </span>
          ))}
        </div>
      ) : (
        <p className="text-[13px] text-muted-foreground">No platforms yet.</p>
      )}
    </SettingsGroup>
  )
}

function ActivationDialog({ open, onOpenChange, agencyName, onActivate }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">Create your agency workspace</DialogTitle>
          <DialogDescription className="text-[13px]">
            <span className="font-medium text-foreground">{agencyName}</span> gets its own workspace
            with the same approval pipeline, scheduling and insights your Clients have.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" size="sm" className="h-8 text-[13px]" onClick={() => onOpenChange(false)}>
            Not now
          </Button>
          <Button size="sm" className="h-8 text-[13px]" onClick={onActivate}>
            Create workspace
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
