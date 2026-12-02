import { useCallback, useState } from 'react'
import { detectSlashCommand } from '@/lib/references'

/**
 * Deliverables and Tasks attached to a draft as "[[Title]]" tokens, on top of
 * a `useMentionDraft()` draft that owns the text.
 *
 * The attach menu opens from the "+" menu or by typing "/" (the "/" is a
 * command, so it is taken out of the text). References are `{ type, id,
 * title, client_id }`.
 */
export function useReferenceDraft(draft) {
  const [pending, setPending] = useState([])
  const [menu, setMenu] = useState(null) // { at, category } | null
  // Stable, so a click-outside listener can depend on it.
  const close = useCallback(() => setMenu(null), [])

  function open(category) {
    setMenu({ at: draft.caret(), category })
  }

  // Returns true when the change was a "/" command and has been handled.
  function slashChange(e) {
    const { value, selectionStart } = e.target
    const slash = detectSlashCommand(value, selectionStart ?? value.length)
    if (!slash) return false
    draft.setText(value.slice(0, slash.at) + value.slice(slash.caret), slash.at)
    setMenu({ at: slash.at, category: null })
    return true
  }

  function select(references) {
    if (!references.length || !menu) return
    draft.replace(menu.at, menu.at, references.map((r) => `[[${r.title}]] `).join(''))
    setPending((prev) => [...prev, ...references])
    setMenu(null)
  }

  function remove(reference) {
    setPending((prev) => prev.filter((r) => !(r.type === reference.type && r.id === reference.id)))
    draft.edit((b) => b.replace(`[[${reference.title}]]`, '').replace(/[ \t]{2,}/g, ' '))
  }

  return {
    pending,
    menu,
    open,
    close,
    slashChange,
    select,
    remove,
    reset: () => { setPending([]); setMenu(null) },
    /** The attached references still in the text. */
    inText: (body) => pending.filter((r) => body.includes(`[[${r.title}]]`)),
  }
}
