-- Acceptance-proof files (entity_type 'acceptance_proof', entity_id = the paper's id) were added in the app
-- (Dec 2026) without teaching attachment_work() about them. The function returned NULL, so the insert policy
-- (can_write_work) rejected the file record for everyone except Admin / Research Coordinator: the file reached
-- storage but its record was refused ("Upload failed"). Readers other than the uploader couldn't see proofs either.
create or replace function public.attachment_work(p_type text, p_id uuid) returns uuid
language sql stable security definer set search_path to 'public' as $function$
  select case p_type
    when 'work' then p_id
    when 'acceptance_proof' then p_id
    when 'phase' then (select work_id from phases where id = p_id)
    when 'task' then (select p.work_id from tasks t join phases p on p.id = t.phase_id where t.id = p_id)
    when 'subtask' then (select p.work_id from subtasks s join tasks t on t.id = s.task_id join phases p on p.id = t.phase_id where s.id = p_id)
    when 'review_round' then (select p.work_id from review_rounds r join phases p on p.id = r.phase_id where r.id = p_id)
    when 'work_update' then (select work_id from work_updates where id = p_id)
    when 'milestone' then (select work_id from milestones where id = p_id)
    when 'risk' then (select work_id from risks where id = p_id)
    when 'deliverable' then (select work_id from deliverables where id = p_id)
    when 'cost_entry' then (select work_id from cost_entries where id = p_id)
    when 'supervision_meeting' then (select work_id from supervision_meetings where id = p_id)
  end
$function$;

-- Recover the proof already uploaded on 14 Dec (file in storage, record refused): keep the latest copy per paper.
insert into public.attachments (entity_type, entity_id, file_name, storage_path, uploaded_by, uploaded_at)
select distinct on (split_part(o.name, '/', 2))
  'acceptance_proof', split_part(o.name, '/', 2)::uuid,
  regexp_replace(split_part(o.name, '/', 3), '^\d+_', ''), o.name,
  case when exists (select 1 from public.profiles p where p.id = o.owner) then o.owner end, o.created_at
from storage.objects o
where o.bucket_id = 'attachments' and o.name like 'acceptance_proof/%'
  and not exists (select 1 from public.attachments a where a.storage_path = o.name)
  and not exists (select 1 from public.attachments a where a.entity_type = 'acceptance_proof' and a.entity_id::text = split_part(o.name, '/', 2))
order by split_part(o.name, '/', 2), o.created_at desc;
