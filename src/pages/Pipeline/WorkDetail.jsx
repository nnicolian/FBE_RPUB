import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabaseClient'
import { badgeClass, deriveHealth } from '../../lib/health'
import { useAuth } from '../../context/AuthContext'
import { canManageWork } from '../../lib/roles'
import { useToast } from '../../context/ToastContext'

import OverviewTab from './tabs/OverviewTab'
import HierarchyTab from './tabs/HierarchyTab'
import AuthorsTab from './tabs/AuthorsTab'
import VenueTab from './tabs/VenueTab'
import FilesTab from './tabs/FilesTab'
import FinanceTab from './tabs/FinanceTab'
import MilestonesTab from './tabs/MilestonesTab'
import RisksTab from './tabs/RisksTab'
import UpdatesTab from './tabs/UpdatesTab'
import MsTab from './tabs/MsTab'
import NavigatorWorkspace from '../../components/navigator/Navigator'
import { FileText, AlertTriangle } from 'lucide-react'
import { listAttachments } from '../../lib/attachments'
import { missingFor, PROOF_ENTITY, GATED_STATUSES } from '../../lib/acceptance'

// Committee Reviews tab removed: the pipeline is self-reported, with no approvals.
const TABS = [
  ['overview', 'Overview'], ['hierarchy', 'Pipeline Progress'], ['authors', 'Authors'],
  ['venue', 'Venue & Submission'], ['files', 'Deliverables & Files'],
  ['finance', 'Costs & Funding'], ['milestones', 'Milestones'], ['risks', 'Risks & Issues'], ['updates', 'Updates'], ['navigator', 'Research Navigator']
]
const STATUSES = ['Pre-Submission', 'Submitted', 'Submitted Abstract', 'Under Review', 'R&R', 'Resubmitted', 'Accepted', 'Published', 'Returned']

export default function WorkDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const { profile } = useAuth()
  const { showToast } = useToast()
  const [work, setWork] = useState(null)
  const [phases, setPhases] = useState([])
  const [milestones, setMilestones] = useState([])
  const [risks, setRisks] = useState([])
  const [updates, setUpdates] = useState([])
  const [deliverables, setDeliverables] = useState([])
  const [costEntries, setCostEntries] = useState([])
  const [settings, setSettings] = useState(null)
  const [meetings, setMeetings] = useState([])
  const [dbCanEdit, setDbCanEdit] = useState(null)
  const [tab, setTab] = useState('overview')
  const [proofCount, setProofCount] = useState(0)
  const [blocked, setBlocked] = useState(null) // { status, missing } after picking a status that isn't allowed yet
  const [loading, setLoading] = useState(true)

  useEffect(() => { load(true) }, [id])

  // The first load shows a spinner; reloads after an edit refresh in place.
  async function load(initial = false) {
    if (initial) setLoading(true)
    const [{ data: w }, { data: p }, { data: m }, { data: r }, { data: u }, { data: d }, { data: c }, { data: s }, { data: sm }] = await Promise.all([
      supabase.from('works').select('*').eq('id', id).single(),
      supabase.from('phases').select('*, tasks(*)').eq('work_id', id).order('seq'),
      supabase.from('milestones').select('*').eq('work_id', id),
      supabase.from('risks').select('*').eq('work_id', id),
      supabase.from('work_updates').select('*').eq('work_id', id).order('update_date', { ascending: false }),
      supabase.from('deliverables').select('*').eq('work_id', id),
      supabase.from('cost_entries').select('*').eq('work_id', id),
      supabase.from('oversight_settings').select('*').single(),
      supabase.from('supervision_meetings').select('*').eq('work_id', id)
    ])
    setMeetings(sm || [])
    try { setProofCount((await listAttachments(PROOF_ENTITY, id)).length) } catch { setProofCount(0) }
    // Ask the database whether this user may edit this paper — it applies the exact
    // access rules (own papers, department for chairs, everything for the Coordinator).
    const { data: ok } = await supabase.rpc('can_write_work', { p_work: id })
    setDbCanEdit(ok === true)
    setWork(w); setPhases(p || []); setMilestones(m || []); setRisks(r || []); setUpdates(u || [])
    setDeliverables(d || []); setCostEntries(c || []); setSettings(s)
    setLoading(false)
  }

  if (loading) return <div className="text-slate-500">Loading…</div>
  if (!work) return <div className="text-rose-600">Work not found (or you don't have access to it).</div>

  const canEdit = dbCanEdit ?? canManageWork(profile, work)
  const health = deriveHealth(work, { phases, milestones, risks, updates }, settings)

  // Returns false when the save failed, so edit forms can stay open.
  async function patchWork(fields) {
    const { error } = await supabase.from('works').update(fields).eq('id', work.id)
    if (!error) setWork(w => ({ ...w, ...fields }))
    showToast(error ? `Could not save: ${error.message}` : 'Saved', error ? 'error' : 'success')
    return !error
  }

  // Accepted / Published only once the paper is complete and has proof (Dean, 7 Dec 2026).
  async function changeStatus(status) {
    const missing = missingFor(status, work, proofCount)
    if (missing.length) { setBlocked({ status, missing }); return }
    setBlocked(null)
    await patchWork({ submission_status: status })
  }
  const legacyMissing = GATED_STATUSES.includes(work.submission_status) ? missingFor(work.submission_status, work, proofCount) : []

  async function deleteWork() {
    if (!confirm(`Delete "${work.title}"? This removes the paper and everything under it (phases, sub-tasks, milestones, risks, updates, files). This cannot be undone.`)) return
    await supabase.from('works').delete().eq('id', work.id)
    showToast('Paper deleted')
    nav('/pipeline')
  }

  return (
    <div className="space-y-4">
      <button className="text-sm text-brand font-semibold" onClick={() => nav('/pipeline')}>&larr; Back to pipeline</button>

      <div className="card bg-gradient-to-br from-white to-blue-50/60">
        <div className="flex justify-between items-start gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-ink-900 text-white flex items-center justify-center shrink-0"><FileText className="h-5 w-5" /></div>
            <div>
              <h1 className="text-xl font-bold leading-tight">{work.title}</h1>
              <p className="text-sm text-slate-500">{work.author_order || work.lead || 'No lead set'} · {[work.department, ...(work.departments || []).filter(d => d !== work.department)].join(' + ')} · {work.research_type || 'Type not set'}</p>
              <p className="text-xs text-slate-500 mt-1">Pipeline phase: <strong>{work.stage || '—'}</strong></p>
            </div>
          </div>
          <div className="text-right space-y-1 shrink-0">
            {canEdit ? (
              <select className="!w-44" value={work.submission_status} onChange={e => changeStatus(e.target.value)}>
                {STATUSES.map(s => {
                  const locked = s !== work.submission_status && missingFor(s, work, proofCount).length > 0
                  return <option key={s} value={s}>{s}{locked ? ' (needs details)' : ''}</option>
                })}
              </select>
            ) : <span className={`badge ${badgeClass(work.submission_status)}`}>{work.submission_status}</span>}
            <div><span className={`badge ${badgeClass(health.status)}`}>{health.status} health</span></div>
            {canEdit && <button className="text-xs text-rose-500 font-semibold" onClick={deleteWork}>Delete this paper</button>}
          </div>
        </div>
      </div>

      {blocked && (
        <div className="card border border-amber-200 bg-amber-50 text-sm">
          <p className="font-semibold text-amber-800 flex items-center gap-1.5"><AlertTriangle className="h-4 w-4" /> Before this paper can be marked {blocked.status}, add:</p>
          <ul className="list-disc ml-6 mt-1 text-amber-900">
            {blocked.missing.map(m => <li key={m.label}>{m.label} <span className="text-amber-700/80">— {m.where} tab</span></li>)}
          </ul>
          <div className="mt-2 flex gap-2">
            {(() => {
              const TAB_OF = { 'Authors': 'authors', 'Venue & Submission': 'venue', 'Overview': 'overview', 'Deliverables & Files': 'files' }
              const first = blocked.missing[0]
              return <button className="btn btn-soft !py-1 !px-2 text-xs" onClick={() => setTab(TAB_OF[first.where] || 'overview')}>Go to {first.where}</button>
            })()}
            <button className="btn btn-ghost !py-1 !px-2 text-xs" onClick={() => setBlocked(null)}>Close</button>
          </div>
        </div>
      )}
      {!blocked && legacyMissing.length > 0 && (
        <div className="card border border-amber-200 bg-amber-50 text-xs text-amber-900">
          <AlertTriangle className="h-3.5 w-3.5 inline -mt-0.5 mr-1" />
          This paper is marked {work.submission_status} but is missing: {legacyMissing.map(m => m.label).join(', ')}. {canEdit ? 'Please complete it.' : ''}
        </div>
      )}

      <div className="border-b border-slate-200 overflow-x-auto">
        <div className="flex gap-1 min-w-max">
          {(work.kpi_category === 'MS Student' ? [TABS[0], TABS[1], ['ms', 'MS Supervision'], ...TABS.slice(2)] : TABS).map(([key, label]) => (
            <button key={key} onClick={() => setTab(key)}
              className={`px-3 py-2 text-sm font-semibold border-b-2 transition whitespace-nowrap ${tab === key ? 'border-brand text-brand' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'ms' && <MsTab work={work} phases={phases} meetings={meetings} canEdit={canEdit} onPatch={patchWork} onReload={() => load()} />}
      {tab === 'overview' && <OverviewTab work={work} health={health} canEdit={canEdit} onPatch={patchWork} />}
      {tab === 'hierarchy' && <HierarchyTab work={work} phases={phases} canEdit={canEdit} onReload={() => load()} />}
      {tab === 'authors' && <AuthorsTab work={work} canEdit={canEdit} onPatch={patchWork} />}
      {tab === 'venue' && <VenueTab work={work} canEdit={canEdit} onPatch={patchWork} />}
      {tab === 'files' && <FilesTab work={work} deliverables={deliverables} canEdit={canEdit} onReload={() => load()} onProofChange={setProofCount} />}
      {tab === 'finance' && <FinanceTab work={work} costEntries={costEntries} canEdit={canEdit} onPatch={patchWork} onReload={() => load()} />}
      {tab === 'milestones' && <MilestonesTab work={work} milestones={milestones} canEdit={canEdit} onReload={() => load()} />}
      {tab === 'risks' && <RisksTab work={work} risks={risks} canEdit={canEdit} onReload={() => load()} />}
      {tab === 'navigator' && <NavigatorWorkspace work={work} canEdit={canEdit} onPatchWork={patchWork} />}
      {tab === 'updates' && <UpdatesTab work={work} updates={updates} canEdit={canEdit} onReload={() => load()} />}
    </div>
  )
}
