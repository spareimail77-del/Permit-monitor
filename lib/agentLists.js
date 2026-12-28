// Server-side dropdown validation for the agent API: every list field must
// match an active permit_options value (case-insensitive), stored as listed.
// Fixes the gap where only location was checked (e.g. unknown applicant names).
const FIELDS = [
  ["area", "area", true], ["permitType", "permit_type", true],
  ["applicant", "applicant", true], ["holder", "holder", false],
  ["issuer", "issuer", false], ["controller", "controller", true],
];
export async function validateLists(supabase, clean) {
  const { data, error } = await supabase.from("permit_options").select("list,value").eq("active", true).limit(1000);
  if (error) return { error: "Dropdown lists could not be checked. Try again." };
  const lists = {};
  for (const o of data || []) (lists[o.list] ||= []).push(o.value);
  const fields = {};
  for (const [key, list, required] of FIELDS) {
    const v = String(clean[key] || "").trim();
    if (!v) { if (required) fields[key] = "Required."; continue; }
    const hit = (lists[list] || []).find((x) => x.trim().toUpperCase() === v.toUpperCase());
    if (!hit) fields[key] = `'${v}' is not in the ${list} list. Valid: ${(lists[list] || []).join(", ")}`;
    else clean[key] = hit;
  }
  for (const c of clean.certificates || []) {
    const hit = (lists.certificate || []).find((x) => x.trim().toUpperCase() === String(c.name).trim().toUpperCase());
    if (!hit) fields.certificates = `Certificate '${c.name}' is not in the certificate list.`;
    else c.name = hit;
  }
  return Object.keys(fields).length ? { fields } : {};
}
export async function audit(supabase, action, permit, detail) {
  const { error } = await supabase.from("agent_audit_log").insert({
    action, permit_id: permit.id, reference: permit.reference, detail,
  });
  return error;
}
