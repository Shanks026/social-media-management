import { describe, it, expect, vi } from 'vitest'
import { getAgencyName, getBranding } from '../../../supabase/functions/_shared/branding.ts'

// E6 split (#236): the emails' branding comes from two tables now: the agency
// name and logos from agency_profile, the white-label flags from agency_plan.
// One shared read replaces the six copies that read agency_subscriptions.

function fakeSupabase(rows = {}) {
  const reads = []
  return {
    reads,
    from: vi.fn((table) => {
      const read = { table, columns: null, filters: [] }
      reads.push(read)
      const chain = {
        select(columns) { read.columns = columns; return chain },
        eq(col, val) { read.filters.push(['eq', col, val]); return chain },
        maybeSingle: async () => ({ data: rows[table] ?? null, error: null }),
      }
      return chain
    }),
  }
}

const profile = {
  agency_name: 'Northwind Social',
  logo_url: 'https://cdn/logo.png',
  logo_horizontal_url: 'https://cdn/logo-h.png',
}

describe('getBranding', () => {
  it('reads the name and logos from the profile and the flags from the plan', async () => {
    const supabase = fakeSupabase({
      agency_profile: profile,
      agency_plan: { branding_agency_sidebar: true, branding_powered_by: true },
    })

    const branding = await getBranding(supabase, 'owner-1')

    expect(branding).toEqual({
      name: 'Northwind Social',
      logo: 'https://cdn/logo.png',
      horizontalLogo: 'https://cdn/logo-h.png',
      showAgencyBranding: true,
      isVelocity: true,
      isQuantum: false,
    })
    expect(supabase.reads.map((r) => r.table).sort()).toEqual(['agency_plan', 'agency_profile'])
    for (const r of supabase.reads) expect(r.filters).toEqual([['eq', 'user_id', 'owner-1']])
    expect(supabase.from).not.toHaveBeenCalledWith('agency_subscriptions')
  })

  it('hides Powered by Tercero when the plan turns it off', async () => {
    const supabase = fakeSupabase({
      agency_profile: profile,
      agency_plan: { branding_agency_sidebar: true, branding_powered_by: false },
    })

    const branding = await getBranding(supabase, 'owner-1')

    expect(branding.isVelocity).toBe(false)
    expect(branding.isQuantum).toBe(true)
  })

  it('shows Tercero branding when the plan has no agency branding', async () => {
    const supabase = fakeSupabase({
      agency_profile: profile,
      agency_plan: { branding_agency_sidebar: false, branding_powered_by: true },
    })

    const branding = await getBranding(supabase, 'owner-1')

    expect(branding.showAgencyBranding).toBe(false)
    expect(branding.isVelocity).toBe(false)
    expect(branding.isQuantum).toBe(false)
  })

  it('leaves the logos empty when the profile has none', async () => {
    const supabase = fakeSupabase({
      agency_profile: { agency_name: 'Northwind Social', logo_url: null, logo_horizontal_url: null },
      agency_plan: { branding_agency_sidebar: true, branding_powered_by: true },
    })

    const branding = await getBranding(supabase, 'owner-1')

    expect(branding.logo).toBeNull()
    expect(branding.horizontalLogo).toBeNull()
    expect(branding.name).toBe('Northwind Social')
  })

  it('falls back to Tercero defaults when the workspace has no rows', async () => {
    const branding = await getBranding(fakeSupabase(), 'missing')

    expect(branding).toEqual({
      name: 'Tercero',
      logo: undefined,
      horizontalLogo: undefined,
      showAgencyBranding: false,
      isVelocity: false,
      isQuantum: false,
    })
  })
})

describe('getAgencyName', () => {
  it('reads the name from the profile', async () => {
    const supabase = fakeSupabase({ agency_profile: { agency_name: 'Northwind Social' } })

    expect(await getAgencyName(supabase, 'owner-1')).toBe('Northwind Social')
    expect(supabase.reads).toEqual([
      { table: 'agency_profile', columns: 'agency_name', filters: [['eq', 'user_id', 'owner-1']] },
    ])
  })

  it('returns null when the workspace has no name', async () => {
    expect(await getAgencyName(fakeSupabase(), 'missing')).toBeNull()
  })
})
