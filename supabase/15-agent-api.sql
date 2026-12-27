-- 15-agent-api.sql
-- Audit log for the agent API (Misty adding permits by API call).
-- Run this in the Supabase SQL editor BEFORE deploying the agent API route.
-- Safe to re-run.

create table if not exists public.agent_audit_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  action text not null,
  permit_id bigint,
  reference text,
  idempotency_key text unique,
  detail jsonb not null default '{}'::jsonb
);

-- No policies: only the server (service role) can read or write this table.
alter table public.agent_audit_log enable row level security;
