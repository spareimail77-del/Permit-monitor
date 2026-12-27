# HSE Permits — project reference

Current-state map of the Permit-monitor app, for anyone (human or AI assistant)
picking the project up. The README keeps the step-by-step build history and
manual test lists; this file describes what the code does now. If the two
disagree, trust the code and fix this file.

Last mapped against commit `80405ad` (21 Dec 2026).

## What it is

A work-permit register for SWWS Salalah, plus generic Forms registers.
Next.js 14 (App Router, plain JavaScript, no TypeScript) on Vercel,
Supabase (Postgres + Auth) for data and sign-in, Cloudinary for permit
document files. Production: https://swws-permit-monitor.vercel.app/

There are no tests, no lint script, and no `package-lock.json` in the repo.
Scripts are only `dev`, `build`, `start` (`package.json`).

## Where things live

| Area | Files |
|---|---|
| Pages | `app/page.js` (dashboard), `app/permits/**`, `app/forms/**`, `app/admin/**`, `app/lists`, `app/trash`, `app/profile`, `app/login`, `app/register`, `app/forgot-password`, `app/change-password`, `app/guest/**` |
| Components | `app/components/**` — biggest: `PermitForm.js`, `ImageEditor.js`, `FormRegister.js`, `PermitsTable.js`, `PermitsBrowser.js`, `DatePicker.js`, `CloseCheckDialog.js`, `PermitTimeline.js` |
| API routes | `app/api/**` (auth, permits + files + bulk, lists, trash, export, forms, admin, guest start, profile) |
| Business rules | `lib/permitRules.js` (validation, validity, certificates), `lib/status.js` (derived status), `lib/omanDate.js`, `lib/permissions.js` (roles), `lib/closeCheck.js`, `lib/locationMatch.js` |
| Data access | `lib/db.js` (signed-in user's RLS-bound client), `lib/supabase/server.js`, `lib/supabase/admin.js` (service role, bypasses RLS), `lib/supabase/middleware.js` + `middleware.js` (session, route guards) |
| Forms registers | `lib/forms/registry.js` (form definitions), `lib/forms/validate.js`, `lib/forms/server.js`, `lib/forms/docxFill.js` (Word export) |
| Export | `lib/exportMaster.js` + `assets/permit-template.xlsx`; Word template `assets/templates/fire-extinguisher-list.docx` |
| Database | `supabase/01-*.sql` … `supabase/15-*.sql`, run in order in the Supabase SQL Editor |
| Styling | `app/globals.css` (monolith, dark default + light theme), `app/components/permits.css`, `app/components/forms.css` |

## Roles and sign-in

Sign-in is Staff ID + password, no real email: the ID maps to a synthetic
`<id>@staff.permit-log.internal` Supabase Auth address (`lib/staffAuth.js`).
Registration is approval-gated (starts `pending`); forgot-password queues a
request and Root issues a one-time temporary password. Roles are defined
only in `lib/permissions.js`:

| Role | Can do |
|---|---|
| Root | Everything, including Admin (users, password requests, Staff ID changes, guest links) and permanent trash purge |
| HSE | View, manage permits/files/lists/forms, trash restore, export |
| Manager | View permits, files, forms; own account. Same permissions as Permit user today |
| Permit user | Same as Manager |
| Guest | Temporary read-only permit view from a guest link; no files, forms, lists, trash, export, or account pages |

Guards are layered: middleware maps URL prefixes to permissions, some API
routes re-check with a fresh profile read, and Postgres RLS is the final
backstop. Note the inconsistency: admin/forms/bulk/export/purge routes
re-check in-route, while permit create/edit, file sign/record/delete/view,
non-location lists, and trash restore rely on middleware + RLS. A 60-second
signed cookie (`lib/sessionCache.js`) caches the viewer for middleware/pages;
data-changing routes that matter re-check the live profile.

## Permits

- Stored status is only `OPEN` / `CLOSED` / `CANCELED`. Open, Expiring soon
  (0–3 days left), and Overdue are derived from `valid_to` against today's
  date in Oman time (`Asia/Muscat`) in `lib/status.js`. "Active" means
  Open + Expiring soon + Overdue. Trashed permits are never counted.
- Required: reference (unique, case-insensitive, reserved even in trash),
  area, location, permit type, job description, applicant, controller,
  valid from/to, and at least one certificate (or exclusive `NA`). Holder,
  issuer, and area authority are optional.
- Validity limits, inclusive day count: HOT 7 days, COLD 14 days,
  COLD BLANKET one calendar month (never under 30 days). A permit type
  containing none of HOT/COLD/BLANKET gets **no limit** in code.
  Dropdown values other than location are not validated server-side, so the
  API accepts free text for area/type/applicant/holder/issuer/controller.
- Certificates are JSONB `[{name, number}]`; each ticked certificate needs
  its own number. `NA` cannot combine with others.
- Closing stamps `closed_at` (Oman date); cancel needs a reason; reopen
  clears both. `paper_missing` is only a tag on a Closed permit (export
  writes `MISSING`). Ordinary close runs a completeness check
  (`CloseCheckDialog`); close-as-missing bypasses it.
- Locations must come from the Root-managed location list (multi-pick,
  fuzzy-matched in the browser, re-checked on the server). Other dropdown
  lists are Root/HSE-managed; values are stored as text snapshots on the
  permit, so hiding/deleting a list value never changes old permits.
- Bulk actions (max 200): close, close-as-missing, trash, export selected,
  undo. No bulk cancel/reopen.
- Dashboard month view filters only Closed/Canceled, by `valid_from`;
  monthly "Total" = all active + that month's Closed/Canceled. The Needs
  Attention "Expiring" tab lists **all** future-ending active permits, not
  just the 0–3-day Expiring-soon status — three different "expiring"
  meanings exist (card/donut, attention tab, its colour bands).

## Files

Permit copy, JSA, one copy per certificate, and unlimited "other" documents.
PDF/JPEG/PNG, 10 MB each; images can be cropped/compressed in the browser
(`ImageEditor.js`). The browser uploads directly to Cloudinary (private)
with a server signature; the server then records the file row in
`permit_files`. Viewing goes through `/api/files/[fileId]/view`, which
redirects to a 5-minute signed Cloudinary URL. Deleting one document is
permanent immediately; deleting a permit only trashes it (files stay until
Root purges).

Known weakness: file recording trusts the client's declared path/type/size
under `permits/<id>/` without verifying the Cloudinary object, and duplicate
storage paths are not guarded. Treat file-record changes carefully.

## Forms registers

Generic, config-driven registers (`lib/forms/registry.js`): currently
**Projects** (name + job/contract number) and **Fire extinguishers**
(IMS-11-03 REV 02; location, place, tag, type, capacity, condition,
remarks; grouped and exported per location as the official Word form).
Records live in `form_records` as JSONB with soft delete. Root/HSE manage;
other members view; guests cannot see Forms. There is no date/due-date
field type or expiry logic in Forms yet. Adding a register means a new
registry entry, plus a Word template if it exports.

## Database

Nine public tables, all with RLS enabled: `permits`, `permit_options`,
`permit_files`, `profiles`, `password_reset_requests`,
`staff_id_change_requests`, `rate_limits`, `guest_links`, `form_records`.
SQL files `01`–`14` build them in order; several must run **before** the
matching code deploy (04, 08, 11, 12). Warnings:

- Do not re-run old SQL files out of order. `02` drops and re-adds the
  certificates column (re-running wipes certificate data); re-running `03`
  after `11` would undo guest protections; re-running `08` after `13`
  would narrow the option-list check.
- Required fields, validity length, certificate shape, and status
  consistency are enforced in app code only, not by DB constraints.
  Direct SQL or service-role writes can bypass them.
- `11-guest-links.sql` loosened the permit-files select policy from `06`:
  Manager/Permit user can read file rows of trashed permits (guests cannot).
- No `updated_at` trigger; app code maintains it. Edit uses optimistic
  concurrency via `expectedUpdatedAt` when the client sends it.

## Environment variables (names only)

`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY` (secret, server only),
`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`,
`AGENT_API_TOKEN` (secret, server only; agent API below),
optional `SESSION_CACHE_SECRET` (falls back to the service-role key).
Preview deployments need their own copies or they cannot reach
Supabase/Cloudinary. Vercel Blob variables exist in the Vercel project but
nothing in the code uses Blob.

Never commit secret values, and keep this repository private: the Excel
template contains hidden dropdown lists with staff names.

## Working on this project

- Read `lib/permissions.js` before touching access, `lib/permitRules.js`
  and `lib/status.js` before touching permit logic, and the relevant
  `supabase/*.sql` before schema changes. New schema changes get the next
  numbered SQL file; never edit an already-run one.
- Use clear commit messages (history so far is all "Add files via upload").
- Silent caps exist (export ids 200, forms export 5000, purge-all 1000,
  dropdown/usage scan limits). If you touch those paths, surface truncation
  instead of failing quietly.
- `lib/supabase.js` is a dead Step-A anon client; nothing imports it.
  Do not build on it.
- Known open items from live checks: dashboard "Expiring"/"Total" labels
  confuse (see above), many permits have no attachments, some holder/issuer
  fields are blank, and location spellings on old permits are inconsistent.

## Agent API (added 27 Dec 2026)

`POST /api/agent/permits` lets Misty (Awesh's assistant) add a permit with one
API call instead of the browser form. Auth: `Authorization: Bearer <AGENT_API_TOKEN>`
(minimum 32 characters; unset/short token refuses everything). Same validation
as the form (`lib/permitRules.js`) plus location-list check, 30/hour/IP rate
limit, an `agent_audit_log` row for every creation (permit is removed if the
audit insert fails), and `Idempotency-Key` support so a retry returns the
first permit instead of duplicating. `GET /api/agent/permits` with the token
is a health check. Requires `supabase/15-agent-api.sql` run first and
`AGENT_API_TOKEN` set in Vercel (Production). Middleware lets `/api/agent`
through without a browser session; the route checks the token itself.
