import { createAdminClient } from "../../../../lib/supabase/admin";
import { validatePermitInput } from "../../../../lib/permitRules";
import { resolveLocation } from "../../../../lib/locationServer";
import { agentTokenOk } from "../../../../lib/agentAuth";
import { allowed, clientIp } from "../../../../lib/rateLimit";
import { validateLists } from "../../../../lib/agentLists";

// Agent API: lets Misty (Awesh's assistant) add a permit with one API call
// instead of filling the browser form. Same validation as the form, plus:
//  - a dedicated Bearer token (AGENT_API_TOKEN), separate from any login
//  - a rate limit
//  - an audit row for every permit created (agent_audit_log)
//  - Idempotency-Key support: retrying with the same key returns the first
//    permit instead of creating a duplicate

export async function GET(request) {
  if (!agentTokenOk(request)) return Response.json({ error: "Not authorized." }, { status: 401 });
  const q = new URL(request.url).searchParams;
  if (!q.has("list")) return Response.json({ ok: true, service: "agent-permits", version: 2 });
  // ?list=open|all|expiring  compact rows for tracking checks
  const supabase = createAdminClient();
  let query = supabase.from("permits")
    .select("reference,area,location,permit_type,job_description,applicant,holder,controller,valid_from,valid_to,status,paper_missing")
    .is("deleted_at", null).order("valid_to").limit(500);
  if (q.get("list") === "open" || q.get("list") === "expiring") query = query.eq("status", "OPEN");
  const { data, error } = await query;
  if (error) return Response.json({ error: "Could not list permits." }, { status: 500 });
  return Response.json({ ok: true, count: data.length, permits: data });
}

export async function POST(request) {
  if (!agentTokenOk(request)) return Response.json({ error: "Not authorized." }, { status: 401 });

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Could not read the permit data." }, { status: 400 });
  }

  const { errors, clean } = validatePermitInput(body);
  if (Object.keys(errors).length > 0) {
    return Response.json({ error: "Please fix the marked fields.", fields: errors }, { status: 400 });
  }

  const supabase = createAdminClient();

  if (!(await allowed(supabase, `agent-permits:${clientIp(request)}`, 30, 3600))) {
    return Response.json({ error: "Too many requests. Try again later." }, { status: 429 });
  }

  const idempotencyKey = (request.headers.get("idempotency-key") || "").slice(0, 100) || null;
  if (idempotencyKey) {
    const { data: prior } = await supabase
      .from("agent_audit_log")
      .select("permit_id, reference")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (prior) return Response.json({ ok: true, id: prior.permit_id, reference: prior.reference, duplicate: true });
  }

  const v = await validateLists(supabase, clean);
  if (v.error) return Response.json({ error: v.error }, { status: 500 });
  if (v.fields) return Response.json({ error: "Please fix the marked fields.", fields: v.fields }, { status: 400 });

  const loc = await resolveLocation(supabase, body, clean.location);
  if (loc.error) return Response.json({ error: loc.error, fields: { location: loc.error } }, { status: 400 });
  clean.location = loc.location;

  const { data, error } = await supabase
    .from("permits")
    .insert({
      reference: clean.reference,
      area: clean.area,
      location: clean.location,
      permit_type: clean.permitType,
      job_description: clean.jobDescription,
      certificates: clean.certificates,
      applicant: clean.applicant,
      holder: clean.holder,
      issuer: clean.issuer,
      area_authority: clean.areaAuthority,
      controller: clean.controller,
      valid_from: clean.validFrom,
      valid_to: clean.validTo,
      status: "OPEN",
    })
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") {
      return Response.json(
        { error: `Permit number ${clean.reference} already exists (it may be in the trash).`, fields: { reference: "This permit number is already used." } },
        { status: 409 }
      );
    }
    console.error("Agent permit save failed:", error);
    return Response.json({ error: "The permit could not be saved. Please try again." }, { status: 500 });
  }

  const { error: auditError } = await supabase.from("agent_audit_log").insert({
    action: "create_permit",
    permit_id: data.id,
    reference: clean.reference,
    idempotency_key: idempotencyKey,
    detail: { area: clean.area, location: clean.location, permit_type: clean.permitType, valid_from: clean.validFrom, valid_to: clean.validTo },
  });
  if (auditError) {
    // No audit row = no permit. Remove it so every agent entry is traceable.
    console.error("Agent audit log failed, removing permit:", auditError);
    await supabase.from("permits").delete().eq("id", data.id);
    return Response.json({ error: "Audit log is not set up yet (run supabase/15-agent-api.sql). Permit was not saved." }, { status: 500 });
  }

  const certs = clean.certificates.filter((c) => String(c.name).toUpperCase() !== "NA");
  const warnings = certs.length ? [`Certificate ${certs.map((c) => `${c.name} ${c.number}`).join(", ")}: remind the team to give the certificate paper/photo if not received.`] : [];
  return Response.json({ ok: true, id: data.id, reference: clean.reference, ...(warnings.length ? { warnings } : {}) });
}
