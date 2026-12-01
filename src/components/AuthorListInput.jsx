import { useEffect, useId, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { Plus, X, ChevronUp, ChevronDown } from 'lucide-react'

// Editable list of co-authors with "+ Add Author". No limit on the number of names.
// Names are suggested from the Researchers list so they match exactly — paper access
// (authors see their own papers) is matched on the researcher's name.
//
// value:    array of names (may include blank rows while editing)
// onChange: receives the new array
// locked:   optional array of names shown first and not removable (e.g. the MS supervisor)
export default function AuthorListInput({ value = [], onChange, locked = [], label = 'Co-authors' }) {
  const listId = useId()
  const [names, setNames] = useState([])

  useEffect(() => {
    supabase.from('researchers').select('name').eq('active', true).order('name')
      .then(({ data }) => setNames((data || []).map(r => r.name)))
  }, [])

  const rows = value.length ? value : []
  const set = (i, v) => onChange(rows.map((r, j) => (j === i ? v : r)))
  const remove = i => onChange(rows.filter((_, j) => j !== i))
  const move = (i, dir) => {
    const j = i + dir
    if (j < 0 || j >= rows.length) return
    const next = [...rows]; [next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }

  return (
    <div>
      <label>{label}</label>
      <div className="space-y-1.5">
        {locked.filter(Boolean).map(n => (
          <div key={`locked-${n}`} className="flex items-center gap-2">
            <input value={n} disabled className="flex-1" />
            <span className="text-xs text-slate-500 w-[84px]">supervisor</span>
          </div>
        ))}
        {rows.map((n, i) => (
          <div key={i} className="flex items-center gap-1">
            <input list={listId} value={n} placeholder={`Co-author ${locked.filter(Boolean).length + i + 1}`}
              onChange={e => set(i, e.target.value)} className="flex-1" />
            <button type="button" className="btn btn-ghost !p-1" title="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ChevronUp className="h-4 w-4" /></button>
            <button type="button" className="btn btn-ghost !p-1" title="Move down" disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ChevronDown className="h-4 w-4" /></button>
            <button type="button" className="btn btn-ghost !p-1 text-red-600" title="Remove author" onClick={() => remove(i)}><X className="h-4 w-4" /></button>
          </div>
        ))}
        <button type="button" className="btn btn-soft !py-1 !px-2 text-xs" onClick={() => onChange([...rows, ''])}>
          <Plus className="h-3.5 w-3.5" /> Add Author
        </button>
      </div>
      <datalist id={listId}>{names.map(n => <option key={n} value={n} />)}</datalist>
    </div>
  )
}

// Trim, drop blanks and duplicates (and any name that is already the lead).
export function cleanAuthors(list, exclude = []) {
  const skip = new Set(exclude.filter(Boolean).map(s => s.trim()))
  const out = []
  for (const raw of list || []) {
    const n = (raw || '').trim()
    if (n && !skip.has(n) && !out.includes(n)) out.push(n)
  }
  return out
}
