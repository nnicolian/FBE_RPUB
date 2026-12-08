import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { PT_STATUSES } from '../lib/workOptions'
import PageHeader from '../components/PageHeader'
import { Download, PieChart, Printer } from 'lucide-react'

// Faculty Survey Report (Research Coordinator, 8 Dec 2026) — live version of her "FBE Survey Analytics"
// report, for the Dean, the Research Coordinator and Department Chairs. Data comes from survey_report():
// no contact details or free-text answers; names only for Admin, Research Coordinator and Dean.

const AREA_SHORT = {
  'Management, leadership & organisational behaviour': 'Management & OB',
  'Marketing, consumer behaviour & digital business': 'Marketing & digital',
  'Finance, accounting & corporate governance': 'Finance & governance',
  'Economics & public policy': 'Economics & policy',
  'Entrepreneurship & innovation': 'Entrepreneurship',
  'Management information systems & technology adoption': 'MIS & tech adoption',
  'Hospitality & tourism management': 'Hospitality & tourism'
}
const HOURS = [['1–2 hrs/week', /^1/], ['3–4 hrs/week', /^3/], ['5+ hrs/week', /^5/], ['Flexible', /flex/i]]
const shortArea = a => AREA_SHORT[a] || a
const shortHours = h => HOURS.find(([, re]) => re.test(h || ''))?.[0] || (h ? h : 'Not given')

const tally = (arr, f) => arr.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m }, {})
const desc = o => Object.entries(o).sort((a, b) => b[1] - a[1])
const pct = (n, t) => (t ? Math.round((100 * n) / t) : 0) + '%'

function SplitBar({ label, rows, test, max }) {
  const pt = rows.filter(r => test(r) && r.rank === 'Part-time').length
  const ft = rows.filter(r => test(r) && r.rank === 'Full-time').length
  return (
    <div className="grid grid-cols-[150px_1fr_36px] items-center gap-2 py-1 text-sm">
      <span className="truncate" title={label}>{label}</span>
      <div className="h-3.5 bg-slate-100 rounded-sm flex overflow-hidden" title={`${pt} part-time, ${ft} full-time`}>
        <div className="h-full bg-accent-700" style={{ width: `${(100 * pt) / max}%` }} />
        <div className="h-full bg-accent-300" style={{ width: `${(100 * ft) / max}%` }} />
      </div>
      <b className="text-right">{pt + ft}</b>
    </div>
  )
}
const Key = () => (
  <div className="text-xs text-slate-500 mb-2 flex items-center gap-3">
    <span className="inline-flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 bg-accent-700" /> Part-time</span>
    <span className="inline-flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 bg-accent-300" /> Full-time</span>
  </div>
)

function csv(rows) { return '﻿' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n') }
function save(name, text) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  a.download = name; a.click(); URL.revokeObjectURL(a.href)
}

export default function SurveyReport() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [f, setF] = useState({ rank: '', dept: '', area: '', hours: '' })

  useEffect(() => {
    supabase.rpc('survey_report').then(({ data: d, error: e }) => {
      if (e) setError(/does not exist|could not find/i.test(e.message) ? 'The survey report has not been set up in the database yet (migration 20261208120000_survey_report.sql).' : e.message)
      else setData(d)
    })
  }, [])

  const rows = useMemo(() => (data?.responses || []).map(r => ({
    ...r, areas: (r.areas || []).map(shortArea), hours: shortHours(r.hours)
  })), [data])

  if (error) return <div className="space-y-4"><PageHeader icon={PieChart} title="Survey Report" /><div className="card text-sm text-rose-600">{error}</div></div>
  if (!data) return <p className="text-slate-400">Loading survey report…</p>

  const showNames = !!data.show_names
  const N = rows.length
  if (!N) return <div className="space-y-4"><PageHeader icon={PieChart} title="Survey Report" /><div className="card text-sm text-slate-500">No survey responses yet.</div></div>

  const PT = rows.filter(r => r.rank === 'Part-time').length, FT = N - PT
  const flex = rows.filter(r => r.hours === 'Flexible').length
  const noAreas = rows.filter(r => !r.areas.length).length
  const avgAreas = (rows.reduce((s, r) => s + r.areas.length, 0) / N).toFixed(1)
  const areaCount = desc(tally(rows.flatMap(r => r.areas), a => a))
  const deptCount = desc(tally(rows, r => r.dept))
  const hoursList = [...HOURS.map(([h]) => h), ...(rows.some(r => r.hours === 'Not given') ? ['Not given'] : [])]
  const hoursCount = hoursList.map(h => [h, rows.filter(r => r.hours === h).length])
  const pipeline = Object.fromEntries((data.pipeline || []).map(p => [p.department, p.works]))
  const depts = [...new Set([...deptCount.map(([d]) => d), ...Object.keys(pipeline)])]
  const areas = areaCount.map(([a]) => a)

  // Focus notes, generated from the data (as in the Coordinator's report).
  const notes = []
  depts.filter(d => !pipeline[d] && rows.some(r => r.dept === d))
    .forEach(d => notes.push(`${d} has ${rows.filter(r => r.dept === d).length} respondents and no work in the pipeline yet. Start there.`))
  const thin = areaCount.filter(([, n]) => n <= 2).map(([a, n]) => `${a} (${n})`)
  if (thin.length) notes.push(`Thin interest in ${thin.join(', ')}. Pipeline work in these areas will need recruiting beyond this survey.`)
  notes.push(`${flex} of ${N} (${pct(flex, N)}) answered "Flexible" for weekly time, so the hours question does not size capacity by itself.`)
  if (FT < 10) notes.push(`Only ${FT} full-time faculty responded — follow up with the remaining full-time faculty before planning around this sample.`)

  const grid = {}; let maxCell = 1
  rows.forEach(r => r.areas.forEach(a => { const k = `${r.dept}|${a}`; grid[k] = (grid[k] || 0) + 1; maxCell = Math.max(maxCell, grid[k]) }))
  const statusCount = tally(rows, r => r.status)

  const list = rows.filter(r => (!f.rank || r.rank === f.rank) && (!f.dept || r.dept === f.dept) && (!f.area || r.areas.includes(f.area)) && (!f.hours || r.hours === f.hours))
  const day = new Date().toISOString().slice(0, 10)

  function exportRespondents() {
    save(`survey_respondents_${day}.csv`, csv([[...(showNames ? ['Name'] : []), 'Rank', 'Department', 'Research areas', 'Hours', 'Status'],
      ...rows.map(r => [...(showNames ? [r.name] : []), r.rank, r.dept, r.areas.join('; '), r.hours, r.status])]))
  }
  function exportSummary() {
    const out = [['Measure', 'Category', 'Part-time', 'Full-time', 'Total']]
    const add = (m, cats, test) => cats.forEach(c => {
      const pt = rows.filter(r => r.rank === 'Part-time' && test(r, c)).length, ft = rows.filter(r => r.rank === 'Full-time' && test(r, c)).length
      out.push([m, c, pt, ft, pt + ft])
    })
    add('Department', deptCount.map(([d]) => d), (r, c) => r.dept === c)
    add('Research area', areas, (r, c) => r.areas.includes(c))
    add('Weekly hours', hoursList, (r, c) => r.hours === c)
    add('Follow-up status', PT_STATUSES, (r, c) => r.status === c)
    save(`survey_summary_${day}.csv`, csv(out))
  }

  return (
    <div className="space-y-4">
      <PageHeader icon={PieChart} title="Survey Report" subtitle={`Faculty research interest survey — ${N} responses, live from the survey.`}
        action={<div className="flex flex-wrap gap-2 print:hidden">
          <button className="btn btn-soft" onClick={exportRespondents}><Download className="h-3.5 w-3.5" /> Respondents (CSV)</button>
          <button className="btn btn-soft" onClick={exportSummary}><Download className="h-3.5 w-3.5" /> Summary (CSV)</button>
          <button className="btn btn-soft" onClick={() => window.print()}><Printer className="h-3.5 w-3.5" /> Print / PDF</button>
        </div>} />

      <div className="card space-y-4">
        {areaCount.length > 0 && <p className="text-xl font-bold">{areaCount[0][0]} draws the most interest, with {areaCount[0][1]} of {N} respondents naming it.</p>}
        <ul className="space-y-2 text-sm">{notes.map(n => <li key={n} className="pl-3 border-l-4 border-amber-500">{n}</li>)}</ul>
        <dl className="flex flex-wrap gap-x-10 gap-y-3">
          {[[N, 'responses'], [PT, 'part-time'], [FT, 'full-time'], [pct(flex, N), 'flexible on hours'], [avgAreas, 'areas chosen per person']].map(([v, l]) => (
            <div key={l}><dt className="text-2xl font-bold">{v}</dt><dd className="text-xs text-slate-500">{l}</dd></div>
          ))}
        </dl>
        {!showNames && <p className="text-xs text-slate-400">Respondents were promised confidentiality, so names are visible only to the Dean and the Research Coordinator.</p>}
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="card">
          <h3 className="font-bold mb-1">Who responded — by department</h3>
          <Key />
          {deptCount.map(([d]) => <SplitBar key={d} label={d} rows={rows} test={r => r.dept === d} max={deptCount[0][1]} />)}
        </div>
        <div className="card">
          <h3 className="font-bold mb-1">Weekly time offered for research</h3>
          <Key />
          {hoursCount.map(([h]) => <SplitBar key={h} label={h} rows={rows} test={r => r.hours === h} max={Math.max(1, ...hoursCount.map(x => x[1]))} />)}
        </div>
      </div>

      <div className="card">
        <h3 className="font-bold">Research areas people want to work in</h3>
        <p className="text-xs text-slate-500 mb-2">Respondents could pick more than one area, so counts add up to more than the number of people.</p>
        <div className="max-w-2xl">{areaCount.map(([a]) => <SplitBar key={a} label={a} rows={rows} test={r => r.areas.includes(a)} max={areaCount[0][1]} />)}</div>
      </div>

      <div className="card">
        <h3 className="font-bold">Which department is interested in what</h3>
        <p className="text-xs text-slate-500 mb-2">Darker cells mark the strongest overlaps — natural starting points for co-author matching.</p>
        <div className="overflow-x-auto">
          <table>
            <thead><tr><th>Department</th>{areas.map(a => <th key={a} className="text-center">{a}</th>)}</tr></thead>
            <tbody>{deptCount.map(([d]) => (
              <tr key={d}><td className="font-semibold">{d}</td>{areas.map(a => {
                const v = grid[`${d}|${a}`] || 0
                return <td key={a} className="text-center" style={{ background: v ? `rgba(11,112,101,${0.12 + (0.55 * v) / maxCell})` : undefined }}>{v || ''}</td>
              })}</tr>
            ))}</tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3 className="font-bold">Faculty interest against the research pipeline</h3>
        <p className="text-xs text-slate-500 mb-2">Respondents per department next to the works the pipeline holds (live). A department with willing faculty and nothing in the pipeline is an open opportunity.</p>
        <table>
          <thead><tr><th>Department</th><th className="text-center">Respondents</th><th className="text-center">Works in pipeline</th><th>Reading</th></tr></thead>
          <tbody>{depts.map(d => {
            const s = rows.filter(r => r.dept === d).length, p = pipeline[d] || 0
            const read = s > 0 && p === 0 ? <span className="font-semibold text-amber-600">Interest, no work yet</span> : s === 0 ? 'No respondents' : p >= s ? 'Pipeline ahead of interest' : 'Capacity available'
            return <tr key={d}><td className="font-semibold">{d}</td><td className="text-center">{s}</td><td className="text-center">{p}</td><td>{read}</td></tr>
          })}</tbody>
        </table>
      </div>

      <div className="card">
        <h3 className="font-bold mb-2">Follow-up progress</h3>
        <div className="flex flex-wrap">
          {PT_STATUSES.map((s, i) => (
            <div key={s} className={`flex-1 min-w-[120px] px-4 py-2 ${i ? 'border-l border-slate-200' : 'pl-0'}`}>
              <b className="block text-2xl">{statusCount[s] || 0}</b><span className="text-xs text-slate-500">{s}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h3 className="font-bold mb-2">Respondents</h3>
        <div className="flex flex-wrap gap-2 mb-3 print:hidden">
          {[['rank', 'All ranks', ['Full-time', 'Part-time']], ['dept', 'All departments', deptCount.map(([d]) => d)], ['area', 'All research areas', areas], ['hours', 'All hours', hoursList]].map(([k, label, vals]) => (
            <select key={k} className="!w-48" value={f[k]} onChange={e => setF(x => ({ ...x, [k]: e.target.value }))}>
              <option value="">{label}</option>{vals.map(v => <option key={v}>{v}</option>)}
            </select>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table>
            <thead><tr>{showNames && <th>Name</th>}<th>Rank</th><th>Department</th><th>Research areas</th><th>Hours</th><th>Status</th></tr></thead>
            <tbody>
              {list.map((r, i) => (
                <tr key={i}>
                  {showNames && <td className="font-semibold">{r.name}</td>}
                  <td>{r.rank}</td><td>{r.dept}</td>
                  <td>{r.areas.length ? r.areas.map(a => <span key={a} className="badge badge-gray mr-1 mb-0.5">{a}</span>) : <span className="text-slate-400">None selected</span>}</td>
                  <td>{r.hours}</td><td>{r.status}</td>
                </tr>
              ))}
              <tr><td colSpan={showNames ? 6 : 5} className="text-slate-400 text-xs">{list.length} of {N} shown</td></tr>
            </tbody>
          </table>
        </div>
        {noAreas > 0 && <p className="text-xs text-slate-400 mt-2">{noAreas} response{noAreas > 1 ? 's' : ''} without a research area appear in department and hours counts but not in area counts.</p>}
      </div>
    </div>
  )
}
