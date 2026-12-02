// The agency's branding as every email renders it (#236). The name and logos
// live on the Agency profile; whether the agency's branding shows, and whether
// "Powered by Tercero" stays, are plan features on the Agency plan.
//
// isVelocity: agency branding with Powered by Tercero.
// isQuantum:  agency branding without it (full white label).

export type Branding = {
  name: string
  logo: string | null | undefined
  horizontalLogo: string | null | undefined
  showAgencyBranding: boolean
  isVelocity: boolean
  isQuantum: boolean
}

// deno-lint-ignore no-explicit-any
export async function getBranding(supabase: any, workspaceUserId: string): Promise<Branding> {
  const [{ data: profile }, { data: plan }] = await Promise.all([
    supabase
      .from('agency_profile')
      .select('agency_name, logo_url, logo_horizontal_url')
      .eq('user_id', workspaceUserId)
      .maybeSingle(),
    supabase
      .from('agency_plan')
      .select('branding_agency_sidebar, branding_powered_by')
      .eq('user_id', workspaceUserId)
      .maybeSingle(),
  ])

  const showAgency = plan?.branding_agency_sidebar ?? false
  const poweredBy = plan?.branding_powered_by ?? true

  return {
    name: profile?.agency_name || 'Tercero',
    logo: profile?.logo_url,
    horizontalLogo: profile?.logo_horizontal_url,
    showAgencyBranding: showAgency,
    isVelocity: showAgency && poweredBy,
    isQuantum: showAgency && !poweredBy,
  }
}

// deno-lint-ignore no-explicit-any
export async function getAgencyName(supabase: any, workspaceUserId: string): Promise<string | null> {
  const { data } = await supabase
    .from('agency_profile')
    .select('agency_name')
    .eq('user_id', workspaceUserId)
    .maybeSingle()
  return data?.agency_name || null
}
