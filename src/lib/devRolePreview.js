import { useSyncExternalStore } from 'react'

/**
 * Dev-only role preview: lets a developer see the app as an Owner, Admin or
 * Member without signing in as one. It changes only what the UI resolves from
 * `usePermissions()`; the database still answers as the real caller, so a
 * previewed Member can read what the real Owner reads.
 *
 * Gated on `import.meta.hot`, which exists on the Vite dev server in any mode
 * (`npm run dev` and `npm run dev:prod`) and is compiled out of `npm run build`.
 */
export const DEV_SERVER = !!import.meta.hot

export const PREVIEW_ROLES = ['owner', 'admin', 'member']

const STORAGE_KEY = 'tercero.devRolePreview'
const listeners = new Set()

function read() {
  if (!DEV_SERVER) return null
  const role = localStorage.getItem(STORAGE_KEY)
  return PREVIEW_ROLES.includes(role) ? role : null
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The previewed role, or null for the real one (always null outside the dev server). */
export function useDevRolePreview() {
  return useSyncExternalStore(subscribe, read, () => null)
}

/** Set the previewed role; null goes back to the real one. */
export function setDevRolePreview(role) {
  if (!DEV_SERVER) return
  if (role) localStorage.setItem(STORAGE_KEY, role)
  else localStorage.removeItem(STORAGE_KEY)
  listeners.forEach((listener) => listener())
}
