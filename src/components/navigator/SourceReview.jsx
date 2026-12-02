import { useMemo, useState } from 'react'
import { Star, Search, Loader2, Plus, Save, Filter, ExternalLink, Sparkles, CheckSquare, Square } from 'lucide-react'
import { findPaper, snowball, semanticScholar, searchTopic, topTopics, doiUrl } from '../../lib/navigator/scholarly'

// Review sources — between gathering and building the request. The researcher sees every candidate paper, unticks
// off-topic ones, stars the most relevant (seeds), adds papers they know (by DOI or title), expands from the seeds
// (citation snowballing in OpenAlex + Semantic Scholar recommendations), narrows by year / citations / type / topic,
// keeps only indexed journals (on by default), and can save the list to the paper so later tools start from it.

export const MAX_SOURCES = 60

export const ORIGIN_LABELS = {
  saved: 'Saved list', added: 'Added by you', search: 'OpenAlex search', s2: 'Semantic Scholar',
  reference: 'Cited by your starred papers', citing: 'Cites your starred papers', journal: 'Target journal', earlier: 'Used in earlier results',
}
const ORIGIN_RANK = { added: 0, saved: 1, earlier: 2, journal: 3, reference: 4, citing: 5, search: 6, s2: 7 }
const KEEP = new Set(['added', 'saved', 'earlier', 'journal'])   // never hidden by filters

/** Merge new candidates into the list (by OpenAlex id), keeping the first origin and any tick / star. */
export function mergeCandidates(list, more, { include = true } = {}) {
  const byId = new Map(list.map((c) => [c.openalex, c]))
  const out = [...list]
  for (const m of more) {
    if (!m?.openalex || byId.has(m.openalex)) continue
    const c = { ...m, included: m.included ?? include, seed: !!m.seed }
    byId.set(c.openalex, c); out.push(c)
  }
  return out
}

/** Indexed-journal check: in the faculty Venue Library, or an OpenAlex "core" journal. null = can't tell. */
export function qualityOf(c, venueNames) {
  if (c.venue && venueNames.has(c.venue.toLowerCase())) return true
  if (c.venue_core === true) return true
  if (c.venue_core === false) return false
  return null
}

export default function SourceReview({ candidates, setCandidates, topic, venues, work, canEdit, onPatchWork, onBuild, onBack }) {
  const thisYear = new Date().getFullYear()
  const [quality, setQuality] = useState(true)
  const [yearFrom, setYearFrom] = useState('')
  const [yearTo, setYearTo] = useState('')
  const [minCites, setMinCites] = useState('')
  const [kinds, setKinds] = useState({ article: true, review: true, other: true })
  const [topicFilter, setTopicFilter] = useState('')
  const [addText, setAddText] = useState('')
  const [addHits, setAddHits] = useState(null)
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')

  const venueNames = useMemo(() => new Set(venues.flatMap((v) => [v.full_name, v.name]).filter(Boolean).map((n) => n.toLowerCase())), [venues])
  const qualityKnown = useMemo(() => candidates.some((c) => c.venue_core !== null && c.venue_core !== undefined), [candidates])
  const topics = useMemo(() => topTopics(candidates, 12), [candidates])
  // Most common topics first; papers in rare (often off-topic) topics sink to the bottom of the list.
  const topicRank = useMemo(() => new Map(topTopics(candidates, 500).map((t, i) => [t.id, i])), [candidates])

  const passes = (c) => {
    if (KEEP.has(c.origin) || c.seed) return true
    if (quality && qualityKnown && qualityOf(c, venueNames) !== true) return false
    if (yearFrom && (c.year || 0) < +yearFrom) return false
    if (yearTo && (c.year || 9999) > +yearTo) return false
    if (minCites && (c.cites || 0) < +minCites) return false
    const k = c.type === 'article' ? 'article' : c.type === 'review' ? 'review' : 'other'
    if (!kinds[k]) return false
    if (topicFilter && c.topic?.id !== topicFilter && !c.fresh) return false
    return true
  }
  const visible = candidates.filter(passes)
    .sort((a, b) => (b.seed - a.seed) || ((b.fresh ? 1 : 0) - (a.fresh ? 1 : 0))
      || ((KEEP.has(b.origin) ? 1 : 0) - (KEEP.has(a.origin) ? 1 : 0))
      || ((topicRank.get(a.topic?.id) ?? 999) - (topicRank.get(b.topic?.id) ?? 999)) || (b.cites - a.cites))
  const hidden = candidates.length - visible.length
  const selected = visible.filter((c) => c.included)
  const seeds = candidates.filter((c) => c.seed)

  const patch = (id, fields) => setCandidates((list) => list.map((c) => (c.openalex === id ? { ...c, ...fields } : c)))
  const setAll = (v) => { const ids = new Set(visible.map((c) => c.openalex)); setCandidates((list) => list.map((c) => (ids.has(c.openalex) ? { ...c, included: v } : c))) }
  // Tick or untick every paper of one research topic (whether or not it is shown).
  const setTopic = (id, v) => setCandidates((list) => list.map((c) => (c.topic?.id === id ? { ...c, included: v } : c)))
  const tickedIn = (id) => candidates.filter((c) => c.topic?.id === id && c.included).length

  async function run(label, fn) {
    setBusy(label); setNote('')
    try { await fn() } catch (e) { setNote(`${label}: ${e.message || e}`) }
    setBusy('')
  }

  const expand = () => run('Expanding from your starred papers', async () => {
    const [snow, s2] = await Promise.all([snowball(seeds), semanticScholar(topic, seeds)])
    // New papers are marked "new" and stay visible even under a topic filter, so they can be reviewed.
    setCandidates((list) => mergeCandidates(list.map(({ fresh, ...c }) => c), [...snow, ...s2.papers].map((p) => ({ ...p, fresh: true })), { include: true }))
    const added = new Set([...snow, ...s2.papers].map((p) => p.openalex)).size
    setNote(`Found ${added} papers around your starred ones${s2.error ? ` (${s2.error}, so OpenAlex results only)` : ''}. New papers are ticked and marked "new" at the top of the list; untick any you don't want (already-listed papers are not repeated).`)
  })

  const searchWithinTopic = (t) => run(`Searching within "${t.name}"`, async () => {
    const more = await searchTopic(topic, { topicId: t.id })
    setCandidates((list) => mergeCandidates(list, more, { include: true }))
    setTopicFilter(t.id)
    setNote(`Added ${more.length} papers from the research topic "${t.name}" (already-listed papers are not repeated).`)
  })

  const lookup = () => run('Looking up the paper', async () => {
    const hits = await findPaper(addText.trim())
    if (!hits.length) { setNote('No matching paper found in OpenAlex. Check the DOI or try the exact title.'); return }
    if (hits.length === 1 && /10\.\d{4,9}\//.test(addText)) { addPaper(hits[0]); return }
    setAddHits(hits)
  })
  const addPaper = (p) => {
    setCandidates((list) => {
      if (list.some((c) => c.openalex === p.openalex)) return list.map((c) => (c.openalex === p.openalex ? { ...c, included: true, origin: 'added' } : c))
      return [{ ...p, origin: 'added', included: true, seed: false }, ...list]
    })
    setAddHits(null); setAddText(''); setNote(`Added: ${p.title}`)
  }

  const saveList = () => run('Saving the list', async () => {
    const d = work.navigator_decisions || {}
    await onPatchWork({ navigator_decisions: { ...d, source_set: {
      ids: selected.map((c) => c.openalex), seeds: seeds.map((c) => c.openalex), saved_at: new Date().toISOString(),
    } } })
    setNote(`Saved ${selected.length} sources to this paper. Later tools will start from this list.`)
  })

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm text-slate-600"><b>Review the sources.</b> Untick papers that are off-topic, star (<Star className="inline h-3.5 w-3.5" />) the most relevant ones, and add papers you know matter. Only ticked papers go to your AI.</p>
        <button className="btn btn-ghost !py-1 text-xs" onClick={onBack}>Change the topic</button>
      </div>

      {/* Filters */}
      <div className="rounded-lg border border-slate-200 p-3 space-y-2">
        <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5"><Filter className="h-3.5 w-3.5" /> Narrow the list</p>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-1.5 font-normal">
            <input type="checkbox" checked={quality} onChange={(e) => setQuality(e.target.checked)} />
            Indexed journals only
          </label>
          <span className="flex items-center gap-1">Years
            <input className="!w-20 !py-1" type="number" placeholder="from" value={yearFrom} onChange={(e) => setYearFrom(e.target.value)} min="1950" max={thisYear} />
            <input className="!w-20 !py-1" type="number" placeholder="to" value={yearTo} onChange={(e) => setYearTo(e.target.value)} min="1950" max={thisYear} />
          </span>
          <span className="flex items-center gap-1">Min. citations
            <input className="!w-20 !py-1" type="number" min="0" value={minCites} onChange={(e) => setMinCites(e.target.value)} />
          </span>
          {[['article', 'Articles'], ['review', 'Reviews'], ['other', 'Other (chapters…)']].map(([k, l]) => (
            <label key={k} className="flex items-center gap-1.5 font-normal"><input type="checkbox" checked={kinds[k]} onChange={(e) => setKinds({ ...kinds, [k]: e.target.checked })} /> {l}</label>
          ))}
        </div>
        <p className="text-[11px] text-slate-400">
          Indexed journals = journals in the faculty Venue Library, or OpenAlex "core" journals (a close stand-in for Scopus / Web of Science coverage).
          {quality && !qualityKnown && ' Journal indexing data is not available for this list, so the filter is not applied.'}
          {' '}Your added, saved and starred papers are never hidden.
        </p>
        {topics.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-slate-500">Research topics in this list (click a name to show only it · <CheckSquare className="inline h-3 w-3" /> tick all · <Square className="inline h-3 w-3" /> untick all · ＋ search for more):</span>
            <button className={`badge ${!topicFilter ? 'badge-purple' : 'badge-gray'}`} onClick={() => setTopicFilter('')}>All</button>
            {topics.map((t) => (
              <span key={t.id} className="inline-flex items-center gap-0.5">
                <button className={`badge ${topicFilter === t.id ? 'badge-purple' : 'badge-gray'}`} onClick={() => setTopicFilter(topicFilter === t.id ? '' : t.id)} title="Show only this topic">{t.name} ({tickedIn(t.id)}/{t.count} ticked)</button>
                <button className="text-emerald-700" onClick={() => setTopic(t.id, true)} title="Tick all papers in this topic"><CheckSquare className="h-3.5 w-3.5" /></button>
                <button className="text-rose-600" onClick={() => setTopic(t.id, false)} title="Untick all papers in this topic"><Square className="h-3.5 w-3.5" /></button>
                <button className="text-accent-700 hover:underline" disabled={!!busy} onClick={() => searchWithinTopic(t)} title="Search again within this topic only (adds more papers)">＋</button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Add a paper / expand */}
      <div className="flex flex-wrap gap-2">
        <input className="flex-1 min-w-[240px]" placeholder="Add a paper you know: paste its DOI or type its title" value={addText}
          onChange={(e) => setAddText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && addText.trim().length > 5) lookup() }} />
        <button className="btn btn-soft" disabled={addText.trim().length < 6 || !!busy} onClick={lookup}><Plus className="h-4 w-4" /> Add</button>
        <button className="btn btn-soft" disabled={!seeds.length || !!busy} onClick={expand} title={seeds.length ? '' : 'Star at least one paper first'}>
          <Sparkles className="h-4 w-4" /> Find more like the starred ({seeds.length})
        </button>
      </div>
      {addHits && (
        <div className="rounded-lg border border-slate-200 p-2 space-y-1">
          <p className="text-xs text-slate-500">Which one? <button className="text-accent-700 ml-2" onClick={() => setAddHits(null)}>Cancel</button></p>
          {addHits.map((h) => (
            <button key={h.openalex} className="block w-full text-left text-sm rounded px-2 py-1 hover:bg-slate-50" onClick={() => addPaper(h)}>
              {h.title} <span className="text-slate-400">· {h.authors[0] || '—'} ({h.year || 'n.d.'}) · {h.venue || '—'}</span>
            </button>
          ))}
        </div>
      )}
      {busy && <p className="text-sm text-slate-500 flex items-center gap-1.5"><Loader2 className="h-4 w-4 animate-spin" /> {busy}…</p>}
      {note && <p className="text-sm text-accent-700">{note}</p>}

      {/* The list */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span><b className="text-slate-700">{selected.length}</b> ticked of {visible.length} shown{hidden > 0 && ` · ${hidden} hidden by the filters`}{selected.length > MAX_SOURCES && <b className="text-amber-700"> · only the first {MAX_SOURCES} ticked papers will be used — untick some</b>}</span>
        <span className="flex gap-2"><button className="text-accent-700" onClick={() => setAll(true)}>Tick all shown</button><button className="text-accent-700" onClick={() => setAll(false)}>Untick all shown</button></span>
      </div>
      <div className="max-h-[480px] overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
        {visible.length === 0 && <p className="p-3 text-sm text-slate-400">No papers match the filters. Loosen them, add papers, or change the topic.</p>}
        {visible.map((c) => (
          <div key={c.openalex} className={`flex gap-2 p-2 text-sm ${c.included ? '' : 'opacity-50'}`}>
            <input type="checkbox" className="mt-1" checked={!!c.included} onChange={(e) => patch(c.openalex, { included: e.target.checked })} />
            <button className={`mt-0.5 ${c.seed ? 'text-amber-500' : 'text-slate-300 hover:text-amber-400'}`} title={c.seed ? 'Starred (seed paper)' : 'Star as most relevant'}
              onClick={() => patch(c.openalex, { seed: !c.seed, included: true })}><Star className="h-4 w-4" fill={c.seed ? 'currentColor' : 'none'} /></button>
            <div className="min-w-0 flex-1">
              <p className="font-medium leading-snug">{c.title}
                {(c.doi || c.openalex) && <a className="ml-1 text-accent-700 inline-flex" href={doiUrl(c.doi) || c.openalex} target="_blank" rel="noreferrer"><ExternalLink className="h-3 w-3" /></a>}
              </p>
              <p className="text-xs text-slate-500">{c.authors.slice(0, 3).join(', ')}{c.authors.length > 3 ? ' et al.' : ''} ({c.year || 'n.d.'}) · {c.venue || '—'} · {c.cites} citations
                {qualityOf(c, venueNames) === true && <span className="ml-1 text-emerald-700">· indexed</span>}
              </p>
              <p className="text-[11px] text-slate-400">{c.fresh && <span className="badge badge-green mr-1">new</span>}{ORIGIN_LABELS[c.origin] || c.origin}{c.topic ? ` · ${c.topic.name}` : ''}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-blue" disabled={!selected.length || !!busy} onClick={() => onBuild(selected.slice(0, MAX_SOURCES))}>
          <Search className="h-4 w-4" /> Prepare the request with {Math.min(selected.length, MAX_SOURCES)} sources
        </button>
        {work && canEdit && onPatchWork && (
          <button className="btn btn-ghost" disabled={!selected.length || !!busy} onClick={saveList}><Save className="h-4 w-4" /> Save this list to the paper</button>
        )}
      </div>
    </div>
  )
}
