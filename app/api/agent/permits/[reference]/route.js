import { createAdminClient } from "../../../../../lib/supabase/admin";
import { validatePermitInput, validateStatusInput, statusPatch } from "../../../../../lib/permitRules";
import { resolveLocation } from "../../../../../lib/locationServer";
import { agentTokenOk } from "../../../../../lib/agentAuth";
import { allowed, clientIp } from "../../../../../lib/rateLimit";
import { validateLists, audit } from "../../../../../lib/agentLists";
import { todayOman } from "../../../../../lib/omanDate";

// Agent API per-permit actions, addressed by permit reference (e.g. 10856):
//  GET    -> read one permit
//  PATCH  {action:"edit", ...partial fields} | {action:"close", missing?, fill?}
//         | {action:"cancel", reason} | {action:"reopen"}
//         | {action:"mark_missing"} | {action:"mark_found"}
//         | {action:"trash"} | {action:"restore"}
// Every change writes an agent_audit_log row; edit validates all dropdowns.
const bad = (error, status = 400, extra = {}) => Response.json({ error, ...extra }, { status });
const COLS = "id,reference,area,location,permit_type,job_description,certificates,applicant,holder,issuer,area_authority,controller,valid_from,valid_to,status,closed_at,cancel_reason,paper_missing,deleted_at,updated_at";

async function load(supabase, reference) {
  const { data } = await supabase.from("permits").select(COLS).ilike("reference", reference).maybeSingle();
  return data;
}
export async function GET(request, { params }) {
  if (!agentTokenOk(request)) return bad("Not authorized.", 401);
  const permit = await load(createAdminClient(), decodeURIComponent(params.reference));
  if (!permit) return bad("Permit not found.", 404);
  return Response.json({ ok: true, permit });
}
export async function PATCH(request, { params }) {
  if (!agentTokenOk(request)) return bad("Not authorized.", 401);
  const body = await request.json().catch(() => null);
  if (!body?.action) return bad("Give an action: edit, close, cancel, reopen, mark_missing, mark_found, trash, restore.");
  const supabase = createAdminClient();
  if (!(await allowed(supabase, `agent-permits:${clientIp(request)}`, 60, 3600))) return bad("Too many requests.", 429);
  const permit = await load(supabase, decodeURIComponent(params.reference));
  if (!permit) return bad("Permit not found.", 404);
  const today = todayOman();
  let patch, detail = {};
  if (body.action === "restore") {
    if (!permit.deleted_at) return bad("Permit is not in the trash.", 409);
    patch = { deleted_at: null, deleted_by: null };
  } else if (permit.deleted_at) return bad("Permit is in the trash. Restore it first.", 409);
  else if (body.action === "trash") patch = { deleted_at: new Date().toISOString(), deleted_by: "agent" };
  else if (body.action === "close") {
    if (permit.status !== "OPEN") return bad("Only an open permit can be closed.", 409);
    patch = statusPatch(permit, "CLOSED", "", today);
    if (body.missing === true) patch.paper_missing = true;
    // fill only still-empty holder/issuer, validated against lists
    const fill = {};
    for (const k of ["holder", "issuer"]) if (body.fill?.[k] && !String(permit[k] || "").trim()) fill[k] = body.fill[k];
    if (Object.keys(fill).length) {
      const probe = { area: permit.area, permitType: permit.permit_type, applicant: permit.applicant, controller: permit.controller, certificates: permit.certificates, ...fill };
      const v = await validateLists(supabase, probe);
      if (v.error) return bad(v.error, 500);
      if (v.fields) return bad("Please fix the marked fields.", 400, { fields: v.fields });
      Object.assign(patch, fill); detail.fill = fill;
    }
    // Awesh rule 2026-12-28: closing needs ALL fields filled. Empty holder/
    // issuer/area authority must be filled via fill{}, unless closing as
    // missing (paper missing). Certificate warning added in response below.
    if (body.missing !== true) {
      const merged = { holder: permit.holder, issuer: permit.issuer, area_authority: permit.area_authority, ...patch };
      const empty = ["holder", "issuer", "area_authority"].filter((k) => !String(merged[k] || "").trim());
      // area authority may also come via fill
      if (body.fill?.areaAuthority && empty.includes("area_authority")) { patch.area_authority = String(body.fill.areaAuthority).trim(); empty.splice(empty.indexOf("area_authority"), 1); }
      if (empty.length) return bad(`Cannot close: fill all fields first (${empty.join(", ")} empty). Send fill:{holder,issuer,areaAuthority} or close with missing:true.`, 400, { fields: Object.fromEntries(empty.map((k) => [k, "Required before closing."])) });
    }
  } else if (body.action === "cancel") {
    if (permit.status !== "OPEN") return bad("Only an open permit can be canceled.", 409);
    const { errors, clean } = validateStatusInput("CANCELED", body.reason);
    if (errors.cancelReason) return bad(errors.cancelReason);
    patch = statusPatch(permit, "CANCELED", clean.cancelReason, today); detail.reason = clean.cancelReason;
  } else if (body.action === "reopen") {
    if (permit.status === "OPEN") return bad("Permit is already open.", 409);
    patch = statusPatch(permit, "OPEN", "", today);
  } else if (body.action === "mark_missing" || body.action === "mark_found") {
    if (permit.status !== "CLOSED") return bad("Only a closed permit can be marked this way.", 409);
    patch = { paper_missing: body.action === "mark_missing" };
  } else if (body.action === "edit") {
    // Partial edit: merge given fields over current values, validate whole permit.
    const merged = {
      reference: permit.reference, area: permit.area, location: permit.location,
      permitType: permit.permit_type, jobDescription: permit.job_description,
      certificates: permit.certificates, applicant: permit.applicant, holder: permit.holder,
      issuer: permit.issuer, areaAuthority: permit.area_authority, controller: permit.controller,
      validFrom: permit.valid_from, validTo: permit.valid_to, ...body,
    };
    delete merged.action;
    const { errors, clean } = validatePermitInput(merged);
    if (Object.keys(errors).length) return bad("Please fix the marked fields.", 400, { fields: errors });
    const loc = await resolveLocation(supabase, merged, clean.location, permit.location || "");
    if (loc.error) return bad(loc.error, 400, { fields: { location: loc.error } });
    clean.location = loc.location;
    const v = await validateLists(supabase, clean);
    if (v.error) return bad(v.error, 500);
    if (v.fields) return bad("Please fix the marked fields.", 400, { fields: v.fields });
    patch = { area: clean.area, location: clean.location, permit_type: clean.permitType,
      job_description: clean.jobDescription, certificates: clean.certificates, applicant: clean.applicant,
      holder: clean.holder, issuer: clean.issuer, area_authority: clean.areaAuthority,
      controller: clean.controller, valid_from: clean.validFrom, valid_to: clean.validTo };
    detail.changed = Object.keys(body).filter((k) => k !== "action");
  } else return bad("Unknown action.");
  const before = { status: permit.status, deleted_at: permit.deleted_at };
  const { data, error } = await supabase.from("permits")
    .update({ ...patch, updated_at: new Date().toISOString() }).eq("id", permit.id).select(COLS).single();
  if (error) { console.error("Agent permit update failed:", error); return bad("Permit could not be saved.", 500); }
  const auditError = await audit(supabase, `${body.action}_permit`, permit, { ...detail, before, after: { status: data.status } });
  if (auditError) console.error("Agent audit failed after update:", auditError);
  const warnings = [];
  const certs = (data.certificates || []).filter((c) => String(c.name).toUpperCase() !== "NA");
  if (certs.length && (body.action === "close" || body.action === "edit")) {
    const { data: certFiles } = await supabase.from("permit_files").select("id").eq("permit_id", permit.id).eq("kind", "certificate").limit(1);
    if (!certFiles?.length) warnings.push(`Certificate ${certs.map((c) => `${c.name} ${c.number}`).join(", ")} has no copy attached - remind the team to give the certificate paper/photo.`);
  }
  return Response.json({ ok: true, action: body.action, permit: data, audit: !auditError, ...(warnings.length ? { warnings } : {}) });
}
