import { useState } from 'react'
import { Pencil } from 'lucide-react'
import AuthorListInput, { cleanAuthors } from '../../../components/AuthorListInput'

export default function AuthorsTab({ work, canEdit, onPatch }) {
  const isMs = work.kpi_category === 'MS Student'
  // On MS papers the supervisor is always the first co-author and is managed on the MS tab.
  const supervisor = isMs ? (work.supervisor || '') : ''
  const coauthors = work.coauthors || []
  const otherCoauthors = supervisor ? coauthors.filter(a => a !== supervisor) : coauthors

  const fresh = () => ({
    lead: work.lead || '', corresponding: work.corresponding || '',
    author_order: work.author_order || '', coauthors: [...otherCoauthors],
    abstract: work.abstract || ''
  })
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(fresh)

  function save() {
    const others = cleanAuthors(draft.coauthors, [draft.lead, supervisor])
    onPatch({
      lead: draft.lead, corresponding: draft.corresponding, author_order: draft.author_order,
      coauthors: supervisor ? [supervisor, ...others] : others,
      abstract: draft.abstract
    })
    setEditing(false)
  }

  const allAuthors = [work.lead, ...coauthors].filter(Boolean)

  return (
    <div className="grid grid-cols-2 gap-4">
      <div className="card">
        <div className="flex justify-between items-center mb-2">
          <h3 className="font-bold">Authorship</h3>
          {canEdit && !editing && <button className="btn btn-ghost !py-1 !px-2 text-xs" onClick={() => { setDraft(fresh()); setEditing(true) }}><Pencil className="h-3.5 w-3.5" /> Edit</button>}
        </div>
        {!editing ? (
          <table>
            <tbody>
              <tr><th>Lead / Primary Author</th><td>{work.lead || '—'}</td></tr>
              <tr>
                <th>Co-authors ({coauthors.length})</th>
                <td>
                  {coauthors.length ? (
                    <ol className="list-decimal pl-5 space-y-0.5">
                      {coauthors.map(a => <li key={a}>{a}{supervisor && a === supervisor ? <span className="text-xs text-slate-500"> · supervisor</span> : null}</li>)}
                    </ol>
                  ) : '—'}
                </td>
              </tr>
              <tr><th>Corresponding Author</th><td>{work.corresponding || '—'}</td></tr>
              <tr><th>Total Authors</th><td>{allAuthors.length || '—'}</td></tr>
              <tr><th>Author Order</th><td>{work.author_order || '—'}</td></tr>
            </tbody>
          </table>
        ) : (
          <div className="space-y-2">
            <div><label>Lead / Primary Author</label><input value={draft.lead} disabled={isMs} onChange={e => setDraft(d => ({ ...d, lead: e.target.value }))} /></div>
            <AuthorListInput locked={supervisor ? [supervisor] : []} value={draft.coauthors}
              onChange={v => setDraft(d => ({ ...d, coauthors: v }))} />
            <div><label>Corresponding Author</label><input value={draft.corresponding} onChange={e => setDraft(d => ({ ...d, corresponding: e.target.value }))} /></div>
            <div><label>Author Order</label><input value={draft.author_order} placeholder="Optional note, e.g. alphabetical" onChange={e => setDraft(d => ({ ...d, author_order: e.target.value }))} /></div>
            <div className="flex gap-2"><button className="btn btn-blue" onClick={save}>Save</button><button className="btn btn-ghost" onClick={() => setEditing(false)}>Cancel</button></div>
          </div>
        )}
      </div>
      <div className="card">
        <h3 className="font-bold mb-2">Paper Description</h3>
        {!editing ? (
          <div className="note">{work.abstract || 'No abstract/description entered.'}</div>
        ) : (
          <textarea rows={6} value={draft.abstract} onChange={e => setDraft(d => ({ ...d, abstract: e.target.value }))} />
        )}
      </div>
    </div>
  )
}
