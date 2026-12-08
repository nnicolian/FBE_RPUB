import { Plus, X } from 'lucide-react'

// One input per co-author, with "+ Add co-author" to add more (Research Coordinator, 8 Dec 2026).
// `value` is an array of names; empty rows are kept while editing and dropped on save by the caller.
export default function CoauthorsInput({ value, onChange, label = 'Co-authors', placeholder = 'Co-author name' }) {
  const rows = value.length ? value : ['']
  const setAt = (i, v) => onChange(rows.map((x, j) => (j === i ? v : x)))
  const remove = (i) => onChange(rows.filter((_, j) => j !== i))
  return (
    <div className="space-y-1.5">
      <label>{label}</label>
      {rows.map((name, i) => (
        <div key={i} className="flex gap-1.5 items-center">
          <input value={name} placeholder={placeholder} onChange={e => setAt(i, e.target.value)} />
          {(rows.length > 1 || name) && (
            <button type="button" className="btn btn-ghost !py-1 !px-2" title="Remove" onClick={() => remove(i)}><X className="h-3.5 w-3.5" /></button>
          )}
        </div>
      ))}
      <button type="button" className="btn btn-soft !py-1 !px-2 text-xs" onClick={() => onChange([...rows, ''])}>
        <Plus className="h-3.5 w-3.5" /> Add co-author
      </button>
    </div>
  )
}

export const cleanNames = (list) => [...new Set((list || []).map(s => String(s).trim()).filter(Boolean))]
