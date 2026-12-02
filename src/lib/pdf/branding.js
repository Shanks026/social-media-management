/**
 * Whether a PDF carries the "Powered by Tercero" line: the plan's
 * `branding_powered_by` flag (Trial, Ignite and Velocity on; Quantum off).
 * A missing flag counts as on, as useSubscription() reads it.
 */
export function showPoweredBy(agency) {
  return agency?.branding_powered_by ?? true
}
