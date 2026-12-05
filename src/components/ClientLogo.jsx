import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'
import { initials } from '@/lib/format'
import { avatarTone } from '@/lib/avatarTone'

// Initial size per avatar size, so the letter reads the same at every scale.
const TEXT = {
  'size-3': 'text-[7px]',
  'size-4': 'text-[8px]',
  'size-5': 'text-[10px]',
  'size-6': 'text-[11px]',
  'size-7': 'text-xs',
  'size-8': 'text-[13px]',
  'size-9': 'text-sm',
  'size-10': 'text-base',
  'size-12': 'text-lg',
  'size-14': 'text-xl',
  'size-16': 'text-2xl',
  'size-20': 'text-3xl',
  'size-28': 'text-4xl',
}

/**
 * The one avatar for a Client (or any agency-like logo holder): its logo,
 * falling back to its first initial on a stable colour, the same palette and
 * hashing as people (`avatarTone`), so one Client keeps one colour everywhere.
 * Logos are rounded squares; people (`MemberAvatar`) are round.
 *
 * `client` is any of { name, logo_url | logoUrl, id }. `size` is a Tailwind
 * size class; `className` adds anything else (a ring, a radius).
 */
export function ClientLogo({ client, size = 'size-5', className }) {
  const name = client?.name || ''
  const src = client?.logo_url || client?.logoUrl
  const radius = size === 'size-3' || size === 'size-4' ? 'rounded-[4px]' : size === 'size-5' || size === 'size-6' ? 'rounded-[5px]' : 'rounded-md'

  return (
    <Avatar className={cn(size, radius, 'shrink-0', className)}>
      <AvatarImage src={src || undefined} alt="" className={cn(radius, 'object-cover')} />
      {/* Decorative, like the image (alt=""): the name beside it is the label,
          so an option reads "Globex", not "G Globex". */}
      <AvatarFallback
        aria-hidden="true"
        className={cn(radius, 'font-semibold leading-none', TEXT[size] ?? 'text-[10px]', avatarTone({ name, id: client?.id }))}
      >
        {initials(name, { max: 1 })}
      </AvatarFallback>
    </Avatar>
  )
}

export default ClientLogo
