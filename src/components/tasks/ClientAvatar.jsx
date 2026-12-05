import { ClientLogo } from '@/components/ClientLogo'

/** A Client's logo or initial: `size="sm"` (20px) or "md" (28px). */
export function ClientAvatar({ client, size = 'sm' }) {
  return <ClientLogo client={client} size={size === 'sm' ? 'size-5' : 'size-7'} />
}

export default ClientAvatar
