import { useState, useRef, useEffect } from 'react'
import { useSubscription } from '@/api/useSubscription'
import { useSaveInvoiceSignatory, uploadBrandingAsset, removeBrandingAsset } from '@/api/agency'
import { useSettingsWindow } from '@/hooks/useSettingsWindow'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  SettingsCard,
  SettingsField,
  SettingsGroup,
  SettingsRow,
  SETTINGS_INPUT,
} from '@/components/settings/SettingsSection'
import { ArrowRight, Building2, Loader2, PenLine, Upload } from 'lucide-react'

/** Settings window → Invoicing: who signs the agency's invoices. Owner only. */
export default function InvoiceSettings() {
  const { data: subscription, isLoading } = useSubscription()
  const { mutateAsync: saveInvoiceSignatory } = useSaveInvoiceSignatory()
  const { open: openSettings } = useSettingsWindow()
  const signatureInputRef = useRef(null)
  const hasInitialized = useRef(false)

  const [isSaving, setIsSaving] = useState(false)
  const [isUploadingSignature, setIsUploadingSignature] = useState(false)

  const [signatoryName, setSignatoryName] = useState('')
  const [signatoryDesignation, setSignatoryDesignation] = useState('')
  const [signatureUrl, setSignatureUrl] = useState(null)

  useEffect(() => {
    if (subscription && !hasInitialized.current) {
      hasInitialized.current = true
      setSignatoryName(subscription.signatory_name || '')
      setSignatoryDesignation(subscription.signatory_designation || '')
      setSignatureUrl(subscription.signature_url || null)
    }
  }, [subscription])

  const hasChanges =
    !!subscription &&
    (signatoryName !== (subscription.signatory_name || '') ||
      signatoryDesignation !== (subscription.signatory_designation || '') ||
      signatureUrl !== (subscription.signature_url || null))

  const handleSignatureUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      setIsUploadingSignature(true)
      const publicUrl = await uploadBrandingAsset(file, 'signatures')
      if (signatureUrl) await removeBrandingAsset(signatureUrl)

      setSignatureUrl(publicUrl)
      toast.success('Signature uploaded. Save to apply it.')
    } catch (err) {
      console.error(err)
      toast.error(err?.key ? err.message : 'Failed to upload signature')
    } finally {
      setIsUploadingSignature(false)
      if (signatureInputRef.current) signatureInputRef.current.value = ''
    }
  }

  const removeSignature = async () => {
    if (signatureUrl) await removeBrandingAsset(signatureUrl)
    setSignatureUrl(null)
    if (signatureInputRef.current) signatureInputRef.current.value = ''
  }

  const handleSave = async () => {
    setIsSaving(true)
    try {
      await saveInvoiceSignatory({
        name: signatoryName,
        designation: signatoryDesignation,
        signatureUrl,
      })
      toast.success('Invoice settings saved')
    } catch (err) {
      console.error(err)
      toast.error('Failed to save invoice settings')
    } finally {
      setIsSaving(false)
    }
  }

  if (isLoading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="space-y-8">
      {/* Where the rest of the invoice header comes from */}
      <SettingsCard>
        <SettingsRow
          icon={Building2}
          label="Agency details"
          description="Name, address, email and website come from your agency profile."
        >
          <Button variant="ghost" size="sm" className="h-8 text-[13px]" onClick={() => openSettings('agency')}>
            Open Agency
            <ArrowRight className="size-3.5" />
          </Button>
        </SettingsRow>
      </SettingsCard>

      <SettingsGroup title="Signatory" description="The person whose name and signature appear on every invoice.">
        <div className="grid gap-4 sm:grid-cols-2">
          <SettingsField label="Full name" htmlFor="signatory-name">
            <Input
              id="signatory-name"
              className={SETTINGS_INPUT}
              value={signatoryName}
              onChange={(e) => setSignatoryName(e.target.value)}
              placeholder="e.g. Priya Sharma"
            />
          </SettingsField>
          <SettingsField label="Designation" htmlFor="signatory-designation">
            <Input
              id="signatory-designation"
              className={SETTINGS_INPUT}
              value={signatoryDesignation}
              onChange={(e) => setSignatoryDesignation(e.target.value)}
              placeholder="e.g. Founder"
            />
          </SettingsField>
        </div>

        <SettingsCard>
          <div className="flex flex-wrap items-center gap-4 px-4 py-3">
            <div className="flex h-12 w-36 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted/30">
              {signatureUrl ? (
                <img src={signatureUrl} alt="Signature" className="max-h-10 max-w-32 object-contain" />
              ) : (
                <PenLine className="size-4 text-muted-foreground" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-foreground">Signature</p>
              <p className="text-[13px] text-muted-foreground">A PNG with a transparent background works best.</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {signatureUrl && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-[13px] text-muted-foreground"
                  onClick={removeSignature}
                  disabled={isUploadingSignature}
                >
                  Remove
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-[13px]"
                onClick={() => signatureInputRef.current?.click()}
                disabled={isUploadingSignature}
              >
                {isUploadingSignature ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
                {signatureUrl ? 'Replace' : 'Upload'}
              </Button>
            </div>
            <input
              ref={signatureInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleSignatureUpload}
              disabled={isUploadingSignature}
            />
          </div>
        </SettingsCard>

        <div className="flex justify-end pt-1">
          <Button size="sm" className="h-8 text-[13px]" onClick={handleSave} disabled={!hasChanges || isSaving}>
            {isSaving && <Loader2 className="size-3.5 animate-spin" />}
            Save changes
          </Button>
        </div>
      </SettingsGroup>
    </div>
  )
}
