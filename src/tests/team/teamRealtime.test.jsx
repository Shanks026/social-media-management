import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// E3 follow-up: useTeamMembers (about 17 mounts) and usePendingInvites each
// subscribed on one topic per workspace. realtime-js returns the SAME channel
// for a repeated topic, so when one mount unmounted, its cleanup removed the
// channel every other mount was still using, and they stopped refreshing
// (the shape of B13). Each mount now gets its own topic, like chat.js.

// Fake realtime with realtime-js's topic de-duplication.
const channels = new Map()
const fetches = { members: 0, invites: 0 }

vi.mock('@/lib/supabase', () => {
  const channel = (topic) => {
    if (channels.has(topic)) return channels.get(topic)
    const ch = {
      topic,
      removed: false,
      handlers: [],
      on(_type, filter, cb) {
        this.handlers.push({ table: filter.table, cb })
        return this
      },
      subscribe() {
        return this
      },
    }
    channels.set(topic, ch)
    return ch
  }
  return {
    supabase: {
      channel,
      removeChannel: (ch) => {
        ch.removed = true
        channels.delete(ch.topic)
      },
      rpc: async () => {
        fetches.members += 1
        return { data: [], error: null }
      },
      from: () => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          gt: () => chain,
          is: () => chain,
          order: async () => {
            fetches.invites += 1
            return { data: [], error: null }
          },
          then: (resolve) => {
            fetches.invites += 1
            resolve({ data: [], error: null })
          },
        }
        return chain
      },
    },
  }
})

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' }, workspaceUserId: 'w1' }),
}))

import { useTeamMembers, usePendingInvites } from '@/api/team'

// Deliver a change on `table` to every live (not removed) handler.
function emitChange(table) {
  for (const ch of channels.values()) {
    if (!ch.removed) ch.handlers.filter((h) => h.table === table).forEach((h) => h.cb({}))
  }
}

function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  return ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

describe('team realtime', () => {
  beforeEach(() => {
    channels.clear()
    fetches.members = 0
    fetches.invites = 0
  })

  it('keeps refreshing the team list after another mount unmounts', async () => {
    const wrapper = makeWrapper()
    const page = renderHook(() => useTeamMembers(), { wrapper })
    const picker = renderHook(() => useTeamMembers(), { wrapper })
    await waitFor(() => expect(page.result.current.isSuccess).toBe(true))
    const before = fetches.members

    picker.unmount()
    act(() => emitChange('agency_members'))

    await waitFor(() => expect(fetches.members).toBeGreaterThan(before))
  })

  it('keeps refreshing pending invites after another mount unmounts', async () => {
    const wrapper = makeWrapper()
    const page = renderHook(() => usePendingInvites(), { wrapper })
    const dialog = renderHook(() => usePendingInvites(), { wrapper })
    await waitFor(() => expect(page.result.current.isSuccess).toBe(true))
    const before = fetches.invites

    dialog.unmount()
    act(() => emitChange('agency_invites'))

    await waitFor(() => expect(fetches.invites).toBeGreaterThan(before))
  })
})
