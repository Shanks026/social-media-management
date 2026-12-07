import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'

// Params that belong to a section and leave with the window.
const SECTION_PARAMS = ['upgrade']

/**
 * The settings window lives in the URL as `?settings=<section>` on whatever
 * page is open, so it opens over your work, links to a section, and Back
 * closes it. `open(section, extra)` and `close()` keep every other query
 * param; `extra` adds section params such as `{ upgrade: 'true' }` (Billing
 * opens the plan change request).
 */
export function useSettingsWindow() {
  const [params, setParams] = useSearchParams()
  const section = params.get('settings')

  const open = useCallback(
    (next = 'profile', extra = {}) =>
      setParams((p) => {
        const n = new URLSearchParams(p)
        SECTION_PARAMS.forEach((k) => n.delete(k))
        n.set('settings', next)
        Object.entries(extra).forEach(([k, v]) => n.set(k, v))
        return n
      }),
    [setParams],
  )

  const close = useCallback(
    () =>
      setParams(
        (p) => {
          const n = new URLSearchParams(p)
          n.delete('settings')
          SECTION_PARAMS.forEach((k) => n.delete(k))
          return n
        },
        { replace: true },
      ),
    [setParams],
  )

  return { section, isOpen: !!section, open, close }
}
