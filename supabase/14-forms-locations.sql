-- 14-forms-locations.sql: fire extinguishers are listed per LOCATION (not per project).
-- Run once in Supabase (SQL Editor -> New query -> paste -> Run), after 13-forms.sql. Safe to run again.
--
-- 1. Rows saved with the first version (project + a "location" that really was the place):
--    the old place moves to "place", and the old project name becomes the location text
--    (you can change it with Edit). Rows that already have a place are left alone.
-- 2. A tag must be unique within a LOCATION (it used to be within a project).

update public.form_records
set data = data || jsonb_build_object('place', coalesce(data ->> 'location', ''), 'location', project_name)
where form_key = 'fire_extinguisher' and not (data ? 'place');

drop index if exists public.form_fe_tag_uniq;

create unique index if not exists form_fe_location_tag_uniq
  on public.form_records (upper(btrim(data ->> 'location')), upper(btrim(data ->> 'tag')))
  where form_key = 'fire_extinguisher' and deleted_at is null;
