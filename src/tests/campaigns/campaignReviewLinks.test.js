// #280: Campaign review links are Owner/Admin. Members can't select
// campaigns.review_token, so src/api never selects `*` on campaigns, and the
// link moves through two database functions.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
vi.mock('@/lib/workspace', () => ({
  resolveWorkspace: async () => ({ workspaceUserId: 'ws-1' }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ workspaceUserId: 'ws-1' }) }))

import { __stub as sb } from '@/lib/supabase'
import {
  CAMPAIGN_COLUMNS,
  createCampaign,
  updateCampaign,
  createCampaignReviewLink,
} from '@/api/campaigns'

beforeEach(() => sb.reset())

describe('Campaign review links (#280)', () => {
  it('creates or replaces the link through create_campaign_review_link', async () => {
    sb.answer('rpc.create_campaign_review_link', { data: 'tok-1', error: null })
    await expect(createCampaignReviewLink('c1')).resolves.toBe('tok-1')
    expect(sb.rpcs('create_campaign_review_link').map((c) => c.args)).toEqual([{ p_campaign_id: 'c1' }])
    expect(sb.writes('campaigns', 'update')).toEqual([])
  })

  it('throws the database refusal', async () => {
    sb.answer('rpc.create_campaign_review_link', { data: null, error: new Error('not_allowed') })
    await expect(createCampaignReviewLink('c1')).rejects.toThrow('not_allowed')
  })

  it('never selects the review token', () => {
    expect(CAMPAIGN_COLUMNS).not.toMatch(/review_token\b(?!_)/)
  })

  it('creating and editing a Campaign return the named columns', async () => {
    await createCampaign({ name: 'X', client_id: 'c' })
    await updateCampaign({ id: 'c1', name: 'Y' })
    const selects = sb.calls.filter((c) => c.table === 'campaigns' && c.method === 'select')
    expect(selects.map((c) => c.args[0])).toEqual([CAMPAIGN_COLUMNS, CAMPAIGN_COLUMNS])
  })

  it('no src file selects * on campaigns', () => {
    const offenders = []
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) {
          if (entry.name !== 'tests') walk(path)
        } else if (/\.jsx?$/.test(entry.name)) {
          const src = readFileSync(path, 'utf8')
          const re = /from\(['"]campaigns['"]\)\s*\.select\(\s*(?:\)|['"`]\s*\*)/g
          if (re.test(src) || /\bcampaigns\s*\(\s*\*/.test(src)) offenders.push(path)
        }
      }
    }
    walk('src')
    expect(offenders).toEqual([])
  })
})
