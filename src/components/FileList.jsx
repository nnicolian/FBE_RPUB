import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { listAttachments, uploadAttachment, deleteAttachment, getAttachmentUrl } from '../lib/attachments'
import { Paperclip, X } from 'lucide-react'

// Drop-in file list + uploader for any entity (work, phase, task, subtask,
// deliverable, cost_entry, review_round). Requires a Supabase Storage
// bucket named "attachments" to exist (see README).
export default function FileList({ entityType, entityId, canEdit = true, onChange }) {
  const { profile } = useAuth()
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { load() }, [entityType, entityId])

  async function load() {
    try {
      const list = await listAttachments(entityType, entityId)
      setFiles(list)
      onChange?.(list.length)
    } catch (e) { /* bucket may not exist yet; fail quietly in UI */ }
  }

  async function onUpload(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setBusy(true); setError('')
    try {
      await uploadAttachment(entityType, entityId, file, profile?.id)
      await load()
    } catch (err) {
      // Show the real reason (permission, file too large, file type not allowed, missing bucket…).
      const msg = String(err?.message || err?.error || err || '')
      const hint = /bucket not found/i.test(msg) ? ' — the "attachments" storage bucket is missing in Supabase.'
        : /row-level security|unauthorized|not allowed|permission/i.test(msg) ? ' — you don’t have permission to add files to this paper, or file storage permissions are not set up.'
        : /payload too large|exceeded the maximum|too large/i.test(msg) ? ' — the file is too large.'
        : /mime|type .* not supported/i.test(msg) ? ' — this file type is not allowed.'
        : ''
      setError(`Upload failed${msg ? `: ${msg}` : ''}${hint}`)
    }
    setBusy(false)
    e.target.value = ''
  }

  async function onOpen(f) {
    try {
      const url = await getAttachmentUrl(f.storage_path)
      window.open(url, '_blank')
    } catch { setError('Could not open file.') }
  }

  async function onDelete(f) {
    if (!confirm(`Delete "${f.file_name}"?`)) return
    await deleteAttachment(f)
    load()
  }

  return (
    <div className="flex flex-wrap gap-1 items-center mt-1">
      {files.map(f => (
        <span key={f.id} className="filechip inline-flex items-center gap-1 !cursor-default">
          <button className="!bg-transparent !border-0 !p-0 underline" onClick={() => onOpen(f)}><Paperclip className="h-3 w-3 inline -mt-0.5 mr-0.5" />{f.file_name}</button>
          {canEdit && <button className="!bg-transparent !border-0 !p-0 text-rose-500" onClick={() => onDelete(f)} aria-label="Delete"><X className="h-3 w-3" /></button>}
        </span>
      ))}
      {canEdit && (
        <label className="text-xs text-brand font-semibold cursor-pointer">
          {busy ? 'Uploading…' : '+ Add file'}
          <input type="file" className="hidden" onChange={onUpload} />
        </label>
      )}
      {error && <div className="text-xs text-rose-500 w-full">{error}</div>}
    </div>
  )
}
