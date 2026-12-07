import { useState, useRef } from 'react'
import { useAuth } from '@/context/AuthContext'
import { uploadAvatar, updateProfile } from '@/api/auth'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { useMyMemberRecord, setMyEmailTaskAssignments } from '@/api/team'
import { SYSTEM_ROLE_PALETTE } from '@/lib/team-roles'
import { useMemberJobRoles } from '@/api/jobRoles'
import JobRoleBadges from '@/components/team/JobRoleBadges'
import { MemberAvatar } from '@/components/MemberAvatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import {
  SettingsCard,
  SettingsField,
  SettingsGroup,
  SettingsRow,
  SETTINGS_INPUT,
} from '@/components/settings/SettingsSection'
import ChangePasswordDialog from '@/components/settings/ChangePasswordDialog'
import {
  Briefcase,
  CalendarDays,
  Check,
  Copy,
  Hash,
  KeyRound,
  ListChecks,
  Loader2,
  ShieldCheck,
  Upload,
} from 'lucide-react'

/**
 * Profile, notifications and security: three sections of the settings window
 * (SettingsWindow), chosen by `section`. The window gives each its title.
 */
export default function ProfileSettings({ section = 'profile' }) {
  if (section === 'notifications') return <NotificationsSection />
  if (section === 'security') return <SecuritySection />
  return <ProfileSection />
}

// ─── Profile ────────────────────────────────────────────────────────────────

function ProfileSection() {
  const { user, userRole } = useAuth()
  const { data: memberRecord } = useMyMemberRecord()
  const { data: memberJobRoles = {} } = useMemberJobRoles()

  // The Owner has no member record, so the role comes from the session.
  const systemRole = memberRecord?.system_role ?? userRole ?? null
  const hasMemberRecord = !!memberRecord
  // A member can hold several job titles, so these come from the join table
  // rather than a column on the member row.
  const myJobRoles = memberJobRoles[user?.id] ?? []

  const saved = {
    fullName: user?.user_metadata?.full_name || '',
    mobileNumber: user?.user_metadata?.mobile_number || '',
    avatarUrl: user?.user_metadata?.avatar_url || '',
  }
  const [fullName, setFullName] = useState(saved.fullName)
  const [mobileNumber, setMobileNumber] = useState(saved.mobileNumber)
  const [avatarUrl, setAvatarUrl] = useState(saved.avatarUrl)
  const [isSaving, setIsSaving] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [copied, setCopied] = useState(false)
  const fileInputRef = useRef(null)

  const hasChanges =
    fullName !== saved.fullName ||
    mobileNumber !== saved.mobileNumber ||
    avatarUrl !== saved.avatarUrl

  const copyUID = () => {
    navigator.clipboard.writeText(user?.id || '')
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleAvatarUpload = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      setIsUploading(true)
      const publicUrl = await uploadAvatar(file)
      setAvatarUrl(publicUrl)
      toast.success('Photo uploaded. Save to apply it.')
    } catch (error) {
      console.error('Upload error:', error)
      toast.error(error?.key ? error.message : 'Failed to upload photo')
    } finally {
      setIsUploading(false)
    }
  }

  const reset = () => {
    setFullName(saved.fullName)
    setMobileNumber(saved.mobileNumber)
    setAvatarUrl(saved.avatarUrl)
  }

  const handleSave = async () => {
    setIsSaving(true)
    try {
      // Also removes the old photo from storage when it changed
      await updateProfile({
        fullName,
        avatarUrl,
        mobileNumber: mobileNumber.trim() || null,
        previousAvatarUrl: saved.avatarUrl,
      })
      toast.success('Profile updated')
    } catch {
      toast.error('Failed to update profile')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="space-y-8">
      {/* Photo */}
      <SettingsGroup title="Photo">
        <div className="flex items-center gap-4">
          <MemberAvatar
            member={{ full_name: fullName, email: user?.email, avatar_url: avatarUrl }}
            size="size-14"
            className="[&_[data-slot=avatar-fallback]]:text-base"
          />
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-[13px]"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
              >
                {isUploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
                {avatarUrl ? 'Replace' : 'Upload'}
              </Button>
              {avatarUrl && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-[13px] text-muted-foreground"
                  onClick={() => setAvatarUrl('')}
                  disabled={isUploading}
                >
                  Remove
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">A square image works best. Shown to your team and in comments.</p>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleAvatarUpload}
            disabled={isUploading}
          />
        </div>
      </SettingsGroup>

      {/* Details */}
      <SettingsGroup title="Details">
        <div className="grid gap-4 sm:grid-cols-2">
          <SettingsField label="Full name" htmlFor="profile-name">
            <Input
              id="profile-name"
              className={SETTINGS_INPUT}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Your name"
            />
          </SettingsField>
          <SettingsField
            label="Mobile number"
            htmlFor="profile-mobile"
            hint="Only the workspace owner and admins see this."
          >
            <Input
              id="profile-mobile"
              type="tel"
              className={SETTINGS_INPUT}
              value={mobileNumber}
              onChange={(e) => setMobileNumber(e.target.value)}
              placeholder="+91 98765 43210"
            />
          </SettingsField>
          <SettingsField
            label="Email"
            htmlFor="profile-email"
            hint="Your sign-in email. It can't be changed here."
            className="sm:col-span-2"
          >
            <Input id="profile-email" className={SETTINGS_INPUT} value={user?.email || ''} disabled readOnly />
          </SettingsField>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          {hasChanges && (
            <Button variant="ghost" size="sm" className="h-8 text-[13px]" onClick={reset} disabled={isSaving}>
              Cancel
            </Button>
          )}
          <Button size="sm" className="h-8 text-[13px]" onClick={handleSave} disabled={!hasChanges || isSaving}>
            {isSaving && <Loader2 className="size-3.5 animate-spin" />}
            Save changes
          </Button>
        </div>
      </SettingsGroup>

      {/* Account facts: read-only */}
      <SettingsGroup title="Account">
        <SettingsCard>
          {systemRole && (
            <SettingsRow icon={ShieldCheck} label="Role">
              <Badge size="sm" className={SYSTEM_ROLE_PALETTE[systemRole]?.badge}>
                {SYSTEM_ROLE_PALETTE[systemRole]?.label ?? systemRole}
              </Badge>
            </SettingsRow>
          )}
          {hasMemberRecord && (
            <SettingsRow icon={Briefcase} label={myJobRoles.length > 1 ? 'Job titles' : 'Job title'}>
              {myJobRoles.length > 0 ? <JobRoleBadges roles={myJobRoles} max={4} /> : null}
            </SettingsRow>
          )}
          <SettingsRow icon={CalendarDays} label="Member since">
            <span className="text-muted-foreground">
              {user?.created_at ? format(new Date(user.created_at), 'd MMM yyyy') : null}
            </span>
          </SettingsRow>
          <SettingsRow icon={Hash} label="User ID">
            <code className="max-w-56 truncate font-mono text-xs text-muted-foreground">{user?.id}</code>
            <Button
              variant="ghost"
              size="icon"
              className="size-7"
              onClick={copyUID}
              aria-label="Copy user ID"
            >
              {copied ? <Check className="size-3.5 text-green-600" /> : <Copy className="size-3.5" />}
            </Button>
          </SettingsRow>
        </SettingsCard>
      </SettingsGroup>
    </div>
  )
}

// ─── Notifications ──────────────────────────────────────────────────────────

function NotificationsSection() {
  const { data: memberRecord } = useMyMemberRecord()

  // Optimistic: the switch tracks local state so it moves under the finger,
  // and falls back to the saved value (defaulting on) until the record loads.
  const [prefOverride, setPrefOverride] = useState(null)
  const [isSavingPrefs, setIsSavingPrefs] = useState(false)
  const emailTaskAssignments = prefOverride ?? memberRecord?.email_task_assignments ?? true

  async function handleToggle(next) {
    setPrefOverride(next)
    setIsSavingPrefs(true)
    try {
      await setMyEmailTaskAssignments(next)
      toast.success(next ? 'Assignment emails on' : 'Assignment emails off')
    } catch (err) {
      setPrefOverride(!next)
      toast.error(err.message || 'Could not save that preference')
    } finally {
      setIsSavingPrefs(false)
    }
  }

  return (
    <SettingsGroup title="Email">
      <SettingsCard>
        <SettingsRow
          icon={ListChecks}
          label="Task assignments"
          description="When someone assigns a task to you. Status changes and comments aren't emailed."
        >
          <Switch
            checked={emailTaskAssignments}
            disabled={memberRecord === undefined || isSavingPrefs}
            onCheckedChange={handleToggle}
            aria-label="Email me about task assignments"
          />
        </SettingsRow>
      </SettingsCard>
    </SettingsGroup>
  )
}

// ─── Security ───────────────────────────────────────────────────────────────

function SecuritySection() {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)

  return (
    <SettingsGroup title="Sign-in">
      <SettingsCard>
        <SettingsRow icon={KeyRound} label="Password" description="Use a long, random password you don't use anywhere else.">
          <Button variant="outline" size="sm" className="h-8 text-[13px]" onClick={() => setOpen(true)}>
            Change password
          </Button>
        </SettingsRow>
      </SettingsCard>
      <ChangePasswordDialog open={open} onOpenChange={setOpen} userEmail={user?.email} />
    </SettingsGroup>
  )
}
