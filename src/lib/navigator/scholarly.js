// Verified scholarly sources from OpenAlex (free, open, no key needed): papers with DOI, year, journal,
// authors, citation counts and abstracts. Everything the Research Navigator says must come from these records.
// https://docs.openalex.org — the "mailto" parameter puts requests in OpenAlex's faster "polite pool".

// Through the app's own relay (worker/index.js), which adds the API key server-side and caches answers.
const BASE = '/api/openalex'
const MAILTO = 'nnicolian@aust.edu.lb'
const SELECT = 'id,doi,display_name,publication_year,cited_by_count,authorships,primary_location,abstract_inverted_index,type,open_access,primary_topic'

// OpenAlex allows 10 requests a second. Requests go through a small queue: at most 3 at a time, spaced out, and a
// "429 rate limit" is retried after a pause (up to 4 times) instead of failing the whole search.
const MAX_PARALLEL = 3
const SPACING_MS = 150
let active = 0
let lastStart = 0
const waiting = []
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function slot() {
  while (active >= MAX_PARALLEL) await new Promise((r) => waiting.push(r))
  active++
  const wait = lastStart + SPACING_MS - Date.now()
  lastStart = Math.max(Date.now(), lastStart + SPACING_MS)
  if (wait > 0) await sleep(wait)
}
function release() { active--; const next = waiting.shift(); if (next) next() }

async function get(path, params) {
  const qs = new URLSearchParams({ ...params, mailto: MAILTO })
  for (let attempt = 0; ; attempt++) {
    await slot()
    let res
    try { res = await fetch(`${BASE}${path}?${qs}`) } finally { release() }
    if (res.ok) return res.json()
    const body = await res.text().catch(() => '')
    if (res.status === 429 && attempt < 4) {
      if (/budget/i.test(body) && !/not affected/i.test(body)) throw new Error("OpenAlex's free daily allowance for this app is used up. Please try again tomorrow.")
      const after = Number(res.headers.get('Retry-After')) || 1
      await sleep(after * 1000 * (attempt + 1) + 250)
      continue
    }
    if (res.status === 429) throw new Error('OpenAlex is busy right now. Please wait a minute and try again.')
    throw new Error(`OpenAlex ${res.status}: ${body}`.slice(0, 200))
  }
}

/** OpenAlex stores abstracts as an inverted index; rebuild the text (shortened). */
function abstractOf(inv, max = 700) {
  if (!inv) return ''
  const words = []
  for (const [w, positions] of Object.entries(inv)) for (const p of positions) words[p] = w
  const text = words.filter(Boolean).join(' ')
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function toSource(w) {
  const src = w.primary_location?.source
  return {
    openalex: w.id,
    doi: w.doi ? w.doi.replace(/^https?:\/\/doi\.org\//i, '').toLowerCase() : null,
    title: w.display_name || '',
    year: w.publication_year || null,
    venue: src?.display_name || '',
    venue_id: src?.id || null,
    authors: (w.authorships || []).slice(0, 4).map((a) => a.author?.display_name).filter(Boolean),
    author_ids: (w.authorships || []).slice(0, 4).map((a) => a.author?.id).filter(Boolean),
    cites: w.cited_by_count || 0,
    open_access: !!w.open_access?.is_oa,
    abstract: abstractOf(w.abstract_inverted_index),
    type: w.type || '',
    venue_type: src?.type || '',
    venue_core: typeof src?.is_core === 'boolean' ? src.is_core : null,   // OpenAlex "core" journal (stand-in for Scopus/WoS-level coverage)
    topic: w.primary_topic ? { id: (w.primary_topic.id || '').split('/').pop(), name: w.primary_topic.display_name } : null,
  }
}

const shortId = (id) => (id || '').split('/').pop()
const tag = (list, origin) => list.map((x) => ({ ...x, origin }))

/** Search phrases in a topic: "a; b; c" (e.g. terms suggested by the researcher's AI) are searched one by one. */
export const phrasesOf = (query) => (query || '').split(/[;\n]/).map((x) => x.trim()).filter((x) => x.length > 2).slice(0, 8)

/**
 * Most relevant papers on a topic: a mix of the most cited (foundations) and recent highly cited (current work).
 * Several phrases ("a; b; c") are searched separately and merged. topicId narrows to one OpenAlex research topic.
 */
export async function searchTopic(query, { foundational = 25, recent = 25, sinceYears = 4, topicId = null } = {}) {
  const since = `${new Date().getFullYear() - sinceYears}-01-01`
  const phrases = phrasesOf(query)
  const list = phrases.length > 1 ? phrases : [query]
  const per = (n) => String(Math.max(6, Math.ceil(n / list.length) + 2))
  const tf = topicId ? `,topics.id:${topicId}` : ''
  const calls = list.flatMap((q) => [
    get('/works', { search: q, 'per-page': per(foundational), sort: 'cited_by_count:desc', select: SELECT, filter: `type:article|review|book-chapter${tf}` }),
    get('/works', { search: q, 'per-page': per(recent), sort: 'relevance_score:desc', select: SELECT, filter: `from_publication_date:${since},type:article|review${tf}` }),
  ])
  const res = await Promise.all(calls)
  const seen = new Set()
  const out = []
  for (const w of res.flatMap((r) => r.results || [])) {
    if (seen.has(w.id)) continue
    seen.add(w.id)
    out.push({ ...toSource(w), origin: 'search' })
  }
  return out
}

/** Works by OpenAlex id (W…), in batches. */
export async function worksByIds(ids, origin = 'saved') {
  const uniq = [...new Set(ids.map(shortId).filter(Boolean))]
  const out = []
  for (let i = 0; i < uniq.length; i += 50) {
    const r = await get('/works', { filter: `ids.openalex:${uniq.slice(i, i + 50).join('|')}`, 'per-page': '50', select: SELECT })
    out.push(...(r.results || []).map(toSource))
  }
  const order = new Map(uniq.map((id, i) => [id, i]))
  return tag(out.sort((a, b) => (order.get(shortId(a.openalex)) ?? 0) - (order.get(shortId(b.openalex)) ?? 0)), origin)
}

/** Works by DOI, in batches (DOIs without an OpenAlex record are dropped: every source must be verifiable). */
export async function worksByDois(dois, origin) {
  const uniq = [...new Set(dois.map((d) => (d || '').toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').trim()).filter((d) => d.startsWith('10.')))]
  const out = []
  for (let i = 0; i < uniq.length; i += 40) {
    const r = await get('/works', { filter: `doi:${uniq.slice(i, i + 40).join('|')}`, 'per-page': '50', select: SELECT })
    out.push(...(r.results || []).map(toSource))
  }
  return tag(out, origin)
}

/** A paper the researcher adds: by DOI (exact) or by title (best matches to choose from). */
export async function findPaper(input) {
  const doi = (input || '').match(/10\.\d{4,9}\/\S+/)
  if (doi) return worksByDois([doi[0].replace(/[.,;]+$/, '')], 'added')
  const r = await get('/works', { search: input, 'per-page': '5', select: SELECT })
  return tag((r.results || []).map(toSource), 'added')
}

/**
 * Citation snowballing from the starred (seed) papers: the works they cite most often (foundations) and
 * the most cited recent works citing them (current work).
 */
export async function snowball(seeds, { refs = 25, citing = 8, sinceYears = 6 } = {}) {
  const ids = seeds.map((s) => shortId(s.openalex)).filter(Boolean).slice(0, 8)
  if (!ids.length) return []
  const r = await get('/works', { filter: `ids.openalex:${ids.join('|')}`, 'per-page': '50', select: 'id,referenced_works' })
  const count = new Map()
  for (const w of r.results || []) for (const ref of w.referenced_works || []) { const k = shortId(ref); count.set(k, (count.get(k) || 0) + 1) }
  const topRefs = [...count.entries()].filter(([k]) => !ids.includes(k)).sort((a, b) => b[1] - a[1]).slice(0, refs).map(([k]) => k)
  const since = `${new Date().getFullYear() - sinceYears}-01-01`
  const [refWorks, ...citingLists] = await Promise.all([
    topRefs.length ? worksByIds(topRefs, 'reference') : Promise.resolve([]),
    ...ids.slice(0, 5).map((id) => get('/works', { filter: `cites:${id},from_publication_date:${since}`, sort: 'cited_by_count:desc', 'per-page': String(citing), select: SELECT })),
  ])
  return [...refWorks, ...citingLists.flatMap((l) => tag((l.results || []).map(toSource), 'citing'))]
}

// Semantic Scholar (free; searches by meaning and recommends similar papers). Used to FIND papers only: every hit is
// looked up again in OpenAlex by DOI, so all sources keep the same verified record. Busy or unavailable → skipped.
const S2 = '/api/s2'
async function s2get(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(res.status === 429 ? 'Semantic Scholar is busy right now' : `Semantic Scholar ${res.status}`)
  return res.json()
}
const s2dois = (papers) => (papers || []).map((p) => p.externalIds?.DOI).filter(Boolean)

/** Semantic Scholar: relevance search on the topic, plus papers recommended from up to 3 starred seeds. */
export async function semanticScholar(query, seeds = [], { limit = 40 } = {}) {
  const dois = []
  let error = null
  try {
    const q = phrasesOf(query).join(' ') || query
    const r = await s2get(`${S2}/graph/v1/paper/search?${new URLSearchParams({ query: q.slice(0, 300), limit: String(limit), fields: 'externalIds' })}`)
    dois.push(...s2dois(r.data))
  } catch (e) { error = e.message || String(e) }
  for (const s of seeds.filter((x) => x.doi).slice(0, 3)) {
    try {
      const r = await s2get(`${S2}/recommendations/v1/papers/forpaper/DOI:${encodeURIComponent(s.doi)}?${new URLSearchParams({ limit: '15', fields: 'externalIds' })}`)
      dois.push(...s2dois(r.recommendedPapers))
    } catch (e) { error = error || e.message || String(e) }
  }
  let papers = []
  try { papers = dois.length ? await worksByDois(dois, 's2') : [] } catch (e) { error = error || e.message }
  return { papers, error }
}

/** Topics most common among a list of sources (for the topic filter). */
export function topTopics(sources, n = 8) {
  const m = new Map()
  for (const s of sources) if (s.topic) { const e = m.get(s.topic.id) || { ...s.topic, count: 0 }; e.count++; m.set(s.topic.id, e) }
  return [...m.values()].sort((a, b) => b.count - a.count).slice(0, n)
}

/** Recent papers in one journal close to the topic — evidence of fit (and novelty risk). */
export async function journalRecent(journalName, query, { n = 6, sinceYears = 4 } = {}) {
  const s = await get('/sources', { search: journalName, 'per-page': '1', select: 'id,display_name,issn_l,works_count,is_oa,apc_usd,host_organization_name' })
  const src = s.results?.[0]
  if (!src) return { journal: null, papers: [] }
  const since = `${new Date().getFullYear() - sinceYears}-01-01`
  const w = await get('/works', {
    search: query, 'per-page': String(n), sort: 'relevance_score:desc', select: SELECT,
    filter: `primary_location.source.id:${src.id.split('/').pop()},from_publication_date:${since}`,
  })
  return {
    journal: { id: src.id, name: src.display_name, issn: src.issn_l, works: src.works_count, oa: src.is_oa, apc_usd: src.apc_usd, publisher: src.host_organization_name },
    papers: tag((w.results || []).map(toSource), 'journal'),
  }
}

/** Journals publishing most on a topic among the retrieved sources. */
export function topVenues(sources, n = 10) {
  const m = new Map()
  for (const s of sources) if (s.venue) m.set(s.venue, (m.get(s.venue) || 0) + 1)
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }))
}

/** Leading authors among the retrieved sources (by number of papers, then citations). */
export function topAuthors(sources, n = 12) {
  const m = new Map()
  for (const s of sources) for (const a of s.authors) {
    const e = m.get(a) || { name: a, papers: 0, cites: 0, recent: 0 }
    e.papers++; e.cites += s.cites; if (s.year && s.year >= new Date().getFullYear() - 4) e.recent++
    m.set(a, e)
  }
  return [...m.values()].sort((a, b) => b.papers - a.papers || b.cites - a.cites).slice(0, n)
}

/** Number the sources S1…Sn (the only references the AI may use). */
export function numberSources(list, max = 60) {
  return list.slice(0, max).map((s, i) => ({ ...s, sid: `S${i + 1}` }))
}

export const doiUrl = (doi) => (doi ? `https://doi.org/${doi}` : null)
