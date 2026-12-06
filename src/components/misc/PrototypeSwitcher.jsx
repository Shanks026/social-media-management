// PROTOTYPE (throwaway, branch prototype/custom-fields): floating bar that
// cycles `?variant=` on the current route. Never rendered in production builds.
import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'

export function useVariant(keys) {
  const [params] = useSearchParams()
  const v = params.get('variant')
  return keys.includes(v) ? v : keys[0]
}

export default function PrototypeSwitcher({ variants }) {
  const [params, setParams] = useSearchParams()
  const keys = variants.map((v) => v.key)
  const current = keys.includes(params.get('variant')) ? params.get('variant') : keys[0]
  const i = keys.indexOf(current)

  const go = (d) => {
    const next = new URLSearchParams(params)
    next.set('variant', keys[(i + d + keys.length) % keys.length])
    setParams(next, { replace: true })
  }

  useEffect(() => {
    const onKey = (e) => {
      const t = e.target
      if (t.closest?.('input, textarea, [contenteditable], [role="combobox"], [role="listbox"]')) return
      if (e.key === 'ArrowLeft') go(-1)
      if (e.key === 'ArrowRight') go(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (import.meta.env.PROD) return null
  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[100] flex items-center gap-1 rounded-full bg-black text-white shadow-2xl px-1.5 py-1.5 text-xs font-medium">
      <button type="button" onClick={() => go(-1)} className="rounded-full p-1.5 hover:bg-white/15"><ChevronLeft className="size-4" /></button>
      <span className="px-2 min-w-48 text-center">
        PROTOTYPE · {current} ({variants[i].name})
      </span>
      <button type="button" onClick={() => go(1)} className="rounded-full p-1.5 hover:bg-white/15"><ChevronRight className="size-4" /></button>
    </div>
  )
}
