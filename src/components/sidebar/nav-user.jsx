import { useState } from 'react'
import {
  LogOut,
  ChevronsUpDown,
  UserPlus,
  X,
  Settings,
  CreditCard,
  SunMoon,
  LifeBuoy,
  MessageSquare,
} from 'lucide-react'
import { useClearSessionCache } from '@/api/auth'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { useAuth } from '@/context/AuthContext'
import { useSubscription } from '@/api/useSubscription'
import { usePermissions } from '@/api/usePermissions'
import { useSettingsWindow } from '@/hooks/useSettingsWindow'
import { useTheme } from '@/components/misc/theme-provider'
import { SYSTEM_ROLE_PALETTE } from '@/lib/team-roles'
import { getLinkedAccounts, removeLinkedAccount, switchToAccount, MAX_LINKED_ACCOUNTS } from '@/lib/accountSwitcher'
import {
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
} from '@/components/ui/sidebar'
import { MemberAvatar } from '@/components/MemberAvatar'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu'
import AddAccountDialog from './AddAccountDialog'

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const SETTINGS_SHORTCUT = IS_MAC ? '⌘,' : 'Ctrl+,'

const THEMES = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
]

const days = (n) => `${n} day${n === 1 ? '' : 's'}`

/**
 * One line for the plan, from the same fields the header pills read:
 * "Trial · 12 days left", "Velocity · renews in 30 days", "Velocity".
 */
function planLine(sub) {
  if (!sub?.plan_name) return null
  const name = sub.plan_name.charAt(0).toUpperCase() + sub.plan_name.slice(1)
  if (sub.is_trial) {
    if (sub.trial_phase === 'grace' || sub.trial_phase === 'expired') return `${name} · ended`
    if (sub.trial_days_remaining == null) return name
    if (sub.trial_days_remaining === 0) return `${name} · ends today`
    return `${name} · ${days(sub.trial_days_remaining)} left`
  }
  if (sub.sub_phase === 'grace' || sub.sub_phase === 'expired') return `${name} · expired`
  if (sub.sub_days_remaining == null) return name
  if (sub.sub_days_remaining === 0) return `${name} · renews today`
  return `${name} · renews in ${days(sub.sub_days_remaining)}`
}

export function NavUser({ user }) {
  const navigate = useNavigate()
  const clearSessionCache = useClearSessionCache()
  const { signOut, userRole } = useAuth()
  const { data: sub } = useSubscription()
  const { canBilling } = usePermissions()
  const { open: openSettings } = useSettingsWindow()
  const { theme, setTheme } = useTheme()
  const [addAccountOpen, setAddAccountOpen] = useState(false)
  const [accounts, setAccounts] = useState(() => getLinkedAccounts())
  const roleLabel = SYSTEM_ROLE_PALETTE[userRole]?.label ?? userRole ?? 'Member'

  const otherAccounts = accounts.filter((a) => a.user_id !== user?.id)
  const atLimit = accounts.length >= MAX_LINKED_ACCOUNTS

  const handleLogout = async () => {
    // Use the coordinated signOut: it clears auth state synchronously (session
    // → null redirects to /login and unmounts the shell in the same render) and
    // cancels the deferred SIGNED_OUT clear. Only then wipe the query cache —
    // clearing it while the shell is still mounted blanks the subscription and
    // flashes the screen.
    await signOut()
    if (user?.id) removeLinkedAccount(user.id)
    clearSessionCache()
  }

  const handleSwitch = async (account) => {
    const { success, error } = await switchToAccount(account.user_id)
    if (success) {
      clearSessionCache()
      navigate('/dashboard')
    } else {
      toast.error(
        error ? `Couldn't switch to ${account.email} — try logging in again.` : 'Failed to switch account.'
      )
      setAccounts(getLinkedAccounts())
    }
  }

  const handleRemove = (e, userId) => {
    e.stopPropagation()
    removeLinkedAccount(userId)
    setAccounts((prev) => prev.filter((a) => a.user_id !== userId))
  }

  const plan = planLine(sub)

  const fullName =
    user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'User'
  const me = {
    full_name: user?.user_metadata?.full_name,
    email: user?.email,
    avatar_url: user?.user_metadata?.avatar_url,
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu onOpenChange={(open) => { if (open) setAccounts(getLinkedAccounts()) }}>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton tooltip="Account" className="h-9 gap-2.5">
              <MemberAvatar member={me} size="size-6" className="[&_span]:text-[10px]" />
              <div className="flex flex-col text-left min-w-0 leading-tight">
                <span className="text-[13px] font-medium text-foreground truncate">{fullName}</span>
                <span className="text-[11px] text-muted-foreground truncate">
                  {roleLabel}
                </span>
              </div>
              <ChevronsUpDown className="ml-auto size-3.5 text-muted-foreground" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-64 [&_[role=menuitem]]:text-[13px] [&_[role=menuitemradio]]:text-[13px]">
            <div className="flex items-center gap-3 px-2 py-2">
              <MemberAvatar member={me} size="size-9" />
              <div className="flex min-w-0 flex-col leading-tight">
                <span className="truncate text-[13px] font-medium">{fullName}</span>
                <span className="truncate text-xs text-muted-foreground">{user?.email}</span>
                <span className="mt-1 truncate text-xs text-muted-foreground">
                  {roleLabel}
                  {plan && <> · {plan}</>}
                </span>
              </div>
            </div>
            <DropdownMenuSeparator />

            <DropdownMenuItem onClick={() => openSettings('profile')}>
              <Settings className="mr-2 size-4" /> Settings
              <DropdownMenuShortcut>{SETTINGS_SHORTCUT}</DropdownMenuShortcut>
            </DropdownMenuItem>
            {canBilling && (
              <DropdownMenuItem onClick={() => openSettings('billing')}>
                <CreditCard className="mr-2 size-4" /> Usage &amp; billing
              </DropdownMenuItem>
            )}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <SunMoon className="mr-2 size-4" /> Theme
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-36">
                <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
                  {THEMES.map((t) => (
                    <DropdownMenuRadioItem key={t.value} value={t.value}>
                      {t.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />

            <DropdownMenuItem onClick={() => navigate('/help')}>
              <LifeBuoy className="mr-2 size-4" /> Help &amp; guides
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate('/help?tab=contact')}>
              <MessageSquare className="mr-2 size-4" /> Send feedback
            </DropdownMenuItem>
            <DropdownMenuSeparator />

            {otherAccounts.length > 0 && (
              <>
                <DropdownMenuLabel className="text-[11px] text-muted-foreground font-normal">
                  Switch account
                </DropdownMenuLabel>
                {otherAccounts.map((account) => (
                  <DropdownMenuItem
                    key={account.user_id}
                    onClick={() => handleSwitch(account)}
                    className="group gap-2.5"
                  >
                    <MemberAvatar member={account} size="size-6" className="[&_span]:text-[10px]" />
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="text-sm truncate">{account.full_name || account.email}</span>
                      <span className="text-xs text-muted-foreground truncate">{account.email}</span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleRemove(e, account.user_id)}
                      className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-foreground shrink-0 transition-opacity"
                      aria-label={`Remove ${account.email}`}
                    >
                      <X className="size-3.5" />
                    </button>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
              </>
            )}

            <DropdownMenuItem
              onClick={() => {
                if (atLimit) {
                  toast.error(`You can link up to ${MAX_LINKED_ACCOUNTS} accounts. Remove one to add another.`)
                  return
                }
                setAddAccountOpen(true)
              }}
              className={atLimit ? 'text-muted-foreground' : undefined}
            >
              <UserPlus className="mr-2 size-4" /> Add another account
              {atLimit && (
                <span className="ml-auto text-xs text-muted-foreground">
                  {accounts.length}/{MAX_LINKED_ACCOUNTS}
                </span>
              )}
            </DropdownMenuItem>

            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleLogout} className="text-destructive">
              <LogOut className="mr-2 size-4" /> Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>

      <AddAccountDialog open={addAccountOpen} onOpenChange={setAddAccountOpen} />
    </SidebarMenu>
  )
}
