// One live review link per Version, and a Client is never left without one.
//
// A new link is minted and sent first. Only once the email is actually
// delivered do the Version's older links stop working; if the send fails or
// EMAIL_MODE blocks it, the new link is retired instead and the old ones keep
// working. Review links are written only here, with the service role, never
// from the browser, since a link lets its holder decide as the Client.
//
// Pure apart from the client and sender passed in, so Vitest can test it
// (src/tests/edge/reviewLink.test.js).

type Result = { error: unknown }
type Filterable = PromiseLike<Result> & {
  eq: (col: string, val: unknown) => Filterable
  neq: (col: string, val: unknown) => Filterable
}
type ServiceClient = {
  // deno-lint-ignore no-explicit-any
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: any; error: any }>
  from: (table: string) => { update: (set: Record<string, unknown>) => Filterable }
}
type SendOutcome = { error: unknown; blocked?: boolean }

export async function rotateReviewLink<T extends SendOutcome>(
  supabase: ServiceClient,
  versionId: string,
  send: (token: string) => Promise<T>,
): Promise<(T & { token: string }) | { error: unknown; blocked?: undefined; token?: undefined }> {
  const { data: token, error: mintError } = await supabase.rpc('generate_version_token', {
    p_version_id: versionId,
  })
  if (mintError || !token) {
    return { error: mintError ?? new Error('Could not create a review link') }
  }

  const outcome = await send(token)
  const delivered = !outcome.error && !outcome.blocked

  if (delivered) {
    // Best effort: the Client already has the new link, so a failed retire
    // only leaves an older link working a little longer.
    const { error } = await supabase
      .from('share_tokens')
      .update({ is_active: false })
      .eq('post_version_id', versionId)
      .eq('is_active', true)
      .neq('token', token)
    if (error) console.error('[review-link] could not retire older links', { versionId, error })
  } else {
    // Nobody received the new link, so it shouldn't stay live.
    const { error } = await supabase.from('share_tokens').update({ is_active: false }).eq('token', token)
    if (error) console.error('[review-link] could not retire the unsent link', { versionId, error })
  }

  return { ...outcome, token }
}
