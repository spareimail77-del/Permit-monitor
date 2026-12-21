-- 13-forms.sql: the Forms area (registers and inspections).
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
--
-- 1. New dropdown lists (fire extinguisher type / capacity, and the inspector / driver
--    lists the vehicle inspection will use next) are allowed in permit_options.
-- 2. form_records: ONE table for every form. The fields of each form live in the "data"
--    column; the project is kept as text (name + job number) so old records never change.
--    Deleting only sets deleted_at (the record can be restored).

do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.permit_options'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%permit_type%'
  loop
    execute format('alter table public.permit_options drop constraint %I', c);
  end loop;
end $$;

alter table public.permit_options
  add constraint permit_options_list_check check (list in
    ('area', 'location', 'permit_type', 'certificate', 'applicant', 'holder', 'issuer', 'controller',
     'fe_type', 'fe_capacity', 'inspector', 'driver'));

create table if not exists public.form_records (
  id bigint generated always as identity primary key,
  form_key text not null,                          -- 'project', 'fire_extinguisher', ...
  form_rev text not null default '',               -- the form revision it was made on, e.g. 'REV 02'
  project_name text not null default '',
  project_job text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by text
);

create index if not exists form_records_key_idx on public.form_records (form_key, id);

-- No two projects with the same name; no two fire extinguishers with the same tag in one project.
create unique index if not exists form_project_name_uniq
  on public.form_records (upper(btrim(data ->> 'name')))
  where form_key = 'project' and deleted_at is null;

create unique index if not exists form_fe_tag_uniq
  on public.form_records (upper(btrim(project_name)), upper(btrim(data ->> 'tag')))
  where form_key = 'fire_extinguisher' and deleted_at is null;

alter table public.form_records enable row level security;

-- Read: everyone except a guest. Deleted records are visible to Root and HSE only (to restore them).
drop policy if exists "Members can read form records" on public.form_records;
create policy "Members can read form records" on public.form_records
  for select using (
    public.active_role() in ('root', 'manager', 'hse', 'permit_user')
    and (deleted_at is null or public.active_role() in ('root', 'hse'))
  );

drop policy if exists "HSE and root can add form records" on public.form_records;
create policy "HSE and root can add form records" on public.form_records
  for insert with check (public.active_role() in ('root', 'hse'));

drop policy if exists "HSE and root can change form records" on public.form_records;
create policy "HSE and root can change form records" on public.form_records
  for update using (public.active_role() in ('root', 'hse'))
  with check (public.active_role() in ('root', 'hse'));

drop policy if exists "Root can delete form records" on public.form_records;
create policy "Root can delete form records" on public.form_records
  for delete using (public.active_role() = 'root');
