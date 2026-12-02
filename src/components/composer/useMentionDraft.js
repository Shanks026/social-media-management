import { useRef, useState } from 'react'
import { detectMention, mentionsIn, removeMentionText } from '@/lib/mentions'

/**
 * The text being written and the people @mentioned in it.
 *
 * `candidates` are `{ id, name, avatar_url }`. With `accessIds` they are
 * flagged `hasAccess` and ordered access-holders first, as one flat list: the
 * keyboard navigation indexes into it, so the menu's two groups have to be
 * contiguous slices of it.
 */
export function useMentionDraft({ candidates, accessIds }) {
  const textareaRef = useRef(null)
  const [body, setBody] = useState('')
  const [picked, setPicked] = useState([])
  const [mention, setMention] = useState(null) // { at, caret, query } | null
  const [activeIndex, setActiveIndex] = useState(0)

  const names = candidates.map((c) => c.name)

  let matches = []
  if (mention) {
    const query = mention.query.toLowerCase()
    matches = candidates
      .filter((c) => c.name.toLowerCase().includes(query))
      .map((c) => ({ ...c, hasAccess: accessIds ? accessIds.has(c.id) : true }))
      .sort((a, b) => Number(b.hasAccess) - Number(a.hasAccess))
  }
  const menuOpen = matches.length > 0

  function trackMention(value, caret) {
    setMention(detectMention(value, caret))
    setActiveIndex(0)
  }

  function focusAt(position) {
    requestAnimationFrame(() => {
      const el = textareaRef.current
      if (el) {
        el.focus()
        el.setSelectionRange(position, position)
      }
    })
  }

  function change(e) {
    const { value, selectionStart } = e.target
    setBody(value)
    trackMention(value, selectionStart ?? value.length)
  }

  // Set the text from outside the box's own typing, tracking any "@" at the caret.
  function setText(value, caret) {
    setBody(value)
    trackMention(value, caret)
  }

  // Put `text` in place of body[from, to) and leave the caret after it.
  function replace(from, to, text) {
    setBody(body.slice(0, from) + text + body.slice(to))
    setMention(null)
    focusAt(from + text.length)
  }

  function caret() {
    return textareaRef.current?.selectionStart ?? body.length
  }

  function select(candidate) {
    if (!candidate || !mention) return
    replace(mention.at, mention.caret, `@${candidate.name} `)
    setPicked((prev) =>
      prev.some((p) => p.id === candidate.id) ? prev : [...prev, candidate],
    )
  }

  function remove(candidate) {
    setPicked((prev) => prev.filter((p) => p.id !== candidate.id))
    setBody((b) => removeMentionText(b, candidate.name, names))
  }

  // Type "@" at the caret for the user, which opens the menu.
  function start() {
    const at = caret()
    const before = body[at - 1]
    const insert = before && !/\s/.test(before) ? ' @' : '@'
    const next = body.slice(0, at) + insert + body.slice(at)
    setText(next, at + insert.length)
    focusAt(at + insert.length)
  }

  // Returns true when the key was for the menu.
  function menuKeyDown(e) {
    if (!menuOpen) return false
    if (e.key === 'ArrowDown') {
      setActiveIndex((i) => Math.min(i + 1, matches.length - 1))
    } else if (e.key === 'ArrowUp') {
      setActiveIndex((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      select(matches[activeIndex])
    } else if (e.key === 'Escape') {
      setMention(null)
    } else {
      return false
    }
    e.preventDefault()
    return true
  }

  function reset() {
    setBody('')
    setPicked([])
    setMention(null)
  }

  return {
    textareaRef,
    body,
    picked,
    matches,
    menuOpen,
    activeIndex,
    setActiveIndex,
    change,
    setText,
    /** Change the text with an updater, as `setState` does. */
    edit: setBody,
    replace,
    caret,
    select,
    remove,
    start,
    menuKeyDown,
    reset,
    /** The picked people the text still mentions. */
    mentions: () => mentionsIn(body.trim(), picked, names),
  }
}
