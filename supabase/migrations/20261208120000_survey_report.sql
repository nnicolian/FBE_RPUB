/*
# Survey Report for Chairs and coordinators (Research Coordinator, 8 Dec 2026)

survey_report() gives the Faculty Survey Report page what it needs, live:
  - one row per survey response: rank (full/part-time), department, research areas,
    weekly hours, follow-up status — no email, phone or free-text answers;
  - the respondent's name only for Admin, Research Coordinator and Dean
    (the survey promised respondents confidentiality; Chairs see the same report without names);
  - works in the research pipeline per department (counts only), so a Chair sees the
    whole Faculty's picture even though they can open only their own department's papers.

Allowed: admin, research_admin, dean, chair. Everyone else gets an error.
Run once in the Supabase SQL Editor of the FBE Research & Publications project.
*/

create or replace function public.survey_report()
returns json
language plpgsql stable security definer set search_path = public as $$
declare
  r text := public.my_role()::text;
  names boolean;
begin
  if r is null or r not in ('admin', 'research_admin', 'dean', 'chair') then
    raise exception 'The survey report is available to the Dean, the Research Coordinator and Department Chairs.';
  end if;
  names := r in ('admin', 'research_admin', 'dean');

  return json_build_object(
    'show_names', names,
    'responses', coalesce((
      select json_agg(json_build_object(
        'name', case when names then s.full_name else null end,
        'rank', case when s.faculty_type ilike 'full%' then 'Full-time' else 'Part-time' end,
        'dept', coalesce(nullif(s.department, ''), 'Other'),
        'areas', coalesce(s.research_areas, '{}'),
        'hours', coalesce(s.hours_per_week, ''),
        'status', coalesce(s.status, 'New'),
        'year', coalesce(s.academic_year, '')
      ) order by s.submitted_at)
      from pt_survey_responses s), '[]'::json),
    'pipeline', coalesce((
      select json_agg(json_build_object('department', d, 'works', n))
      from (select coalesce(nullif(w.department, ''), 'Other') d, count(*)::int n
              from works w group by 1) x), '[]'::json)
  );
end $$;

revoke execute on function public.survey_report() from public, anon;
grant execute on function public.survey_report() to authenticated;
