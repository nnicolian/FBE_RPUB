import { supabase } from './supabaseClient'

const BUCKET = 'attachments'

// entityType: 'work' | 'phase' | 'task' | 'subtask' | 'deliverable' | 'cost_entry' | 'review_round'
export async function listAttachments(entityType, entityId) {
  const { data, error } = await supabase
    .from('attachments')
    .select('*')
    .eq('entity_type', entityType)
    .eq('entity_id', entityId)
    .order('uploaded_at', { ascending: false })
  if (error) throw error
  return data || []
}

// Storage keys only accept plain characters: spaces, accents, Arabic letters, en dashes, quotes, # ? [ ] etc. in a
// file name make the upload fail ("Invalid key"). The key gets a safe version; the original name is kept in the
// attachments table and shown to users (14 Dec 2026).
export function safeStorageName(name) {
  const dot = name.lastIndexOf('.')
  const base = (dot > 0 ? name.slice(0, dot) : name).normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  const ext = dot > 0 ? name.slice(dot + 1).replace(/[^A-Za-z0-9]/g, '').slice(0, 10) : ''
  const clean = base.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_+/g, '_').replace(/^[_.]+|[_.]+$/g, '').slice(0, 80) || 'file'
  return ext ? `${clean}.${ext.toLowerCase()}` : clean
}

export async function uploadAttachment(entityType, entityId, file, uploadedBy) {
  const path = `${entityType}/${entityId}/${Date.now()}_${safeStorageName(file.name)}`
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file)
  if (upErr) throw upErr
  const { data, error } = await supabase.from('attachments').insert({
    entity_type: entityType, entity_id: entityId,
    file_name: file.name, storage_path: path, uploaded_by: uploadedBy
  }).select().single()
  if (error) throw error
  return data
}

export async function deleteAttachment(attachment) {
  await supabase.storage.from(BUCKET).remove([attachment.storage_path])
  await supabase.from('attachments').delete().eq('id', attachment.id)
}

export async function getAttachmentUrl(storagePath) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(storagePath, 60 * 10)
  if (error) throw error
  return data.signedUrl
}
