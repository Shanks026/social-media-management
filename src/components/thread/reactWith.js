import { toast } from 'sonner'

/**
 * Wrap a thread's reaction toggle: run it, refresh, and toast a failure.
 * `toggle(emoji)` is the thread's own RPC call for one message.
 */
export function reactWith(toggle, onReacted) {
  return async (emoji) => {
    try {
      await toggle(emoji)
      onReacted()
    } catch (err) {
      toast.error(err.message || 'Failed to react')
    }
  }
}
