// Prospect stages (spec #311, ADR 0014 "Prospect Stages"): pure helpers over
// a workspace's prospect_stage Vocabulary (buildVocabularies in
// ./vocabularies.js). Screens read the pipeline by Anchor (open, proposal,
// won, lost), never by a named Stage. No JSX (ADR 0006).

import { vocabularyMeta } from './vocabularies'

const VOCABULARY = 'prospect_stage'

/** The Anchor of a Prospect's Stage, or null when the Stage is unknown. */
export function stageAnchor(vocabularies, stage) {
  return vocabularies?.find(VOCABULARY, stage)?.anchor ?? null
}

/** How many Prospects sit in each Anchor's Stages: { open, proposal, won, lost }. */
export function countByAnchor(prospects, vocabularies) {
  const counts = Object.fromEntries(vocabularyMeta(VOCABULARY).anchors.map((a) => [a, 0]))
  for (const p of prospects) {
    const anchor = stageAnchor(vocabularies, p.stage)
    if (anchor in counts) counts[anchor] += 1
  }
  return counts
}

/**
 * The Stages a Prospect list filters by, in the workspace's order: every
 * active Stage, plus an archived one while Prospects still sit in it. Each
 * carries `count`, how many of `prospects` are in it.
 */
export function stageFilters(vocabularies, prospects) {
  const counts = new Map()
  for (const p of prospects) counts.set(p.stage, (counts.get(p.stage) ?? 0) + 1)
  return (vocabularies?.values(VOCABULARY) ?? [])
    .filter((s) => !s.is_archived || counts.has(s.key))
    .map((s) => ({ ...s, count: counts.get(s.key) ?? 0 }))
}

/** Convert to Client is offered for a Prospect in a won Stage that has no Client yet. */
export function canConvertToClient(prospect, vocabularies) {
  return !!prospect && !prospect.converted_client_id && stageAnchor(vocabularies, prospect.stage) === 'won'
}
