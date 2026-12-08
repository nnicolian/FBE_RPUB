// What a paper needs before it can be marked Accepted or Published (Dean, 7 Dec 2026).
// Accepted: authors, venue, classification, submission details, and an acceptance proof file
// (the editor's email or letter) in the paper's "Acceptance proof" slot.
// Published: everything for Accepted, plus a DOI or publication link and the published date.

export const PROOF_ENTITY = 'acceptance_proof'
export const GATED_STATUSES = ['Accepted', 'Published']

import { publicationKind } from './workOptions'

const filled = v => (Array.isArray(v) ? v.length > 0 : String(v ?? '').trim() !== '')

// Each check: [label shown to the user, where to fill it in, test].
const ACCEPTED_CHECKS = [
  ['Lead / primary author', 'Authors', w => filled(w.lead)],
  ['Author order', 'Authors', w => filled(w.author_order)],
  ['Venue (journal or conference)', 'Venue & Submission', w => filled(w.venue)],
  // Conference papers have no ranking, so only journal (and other) outputs need a Q1–Q4 quality.
  ['Venue quality (Q1–Q4)', 'Venue & Submission', w => publicationKind(w) === 'Conference' || filled(w.venue_quality)],
  ['Research type', 'Overview', w => filled(w.research_type)],
  ['KPI category', 'Overview', w => filled(w.kpi_category)],
  ['Actual submission date', 'Venue & Submission', w => filled(w.actual_submission)],
  ['Manuscript ID', 'Venue & Submission', w => filled(w.manuscript_id)]
]
const PUBLISHED_CHECKS = [
  ['DOI or publication link', 'Venue & Submission', w => filled(w.doi)],
  ['Published date', 'Venue & Submission', w => filled(w.published_on)]
]

/** What's missing before `status` can be chosen: [{ label, where }]. Empty = allowed. */
export function missingFor(status, work, proofCount) {
  if (!GATED_STATUSES.includes(status)) return []
  const checks = status === 'Published' ? [...ACCEPTED_CHECKS, ...PUBLISHED_CHECKS] : ACCEPTED_CHECKS
  const out = checks.filter(([, , ok]) => !ok(work)).map(([label, where]) => ({ label, where }))
  if (!(proofCount > 0)) out.push({ label: 'Acceptance proof file (editor’s email or letter)', where: 'Deliverables & Files' })
  return out
}
