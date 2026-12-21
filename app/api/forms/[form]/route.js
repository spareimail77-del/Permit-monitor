import { getSupabase } from "../../../../lib/db";
import { getViewerStrict as getViewer } from "../../../../lib/viewer";
import { can } from "../../../../lib/permissions";
import { formBySlug, listKeysOf } from "../../../../lib/forms/registry";
import { validateRecord, firstError } from "../../../../lib/forms/validate";
import { dbMessage, fetchFormLists, resolveProject } from "../../../../lib/forms/server";

// Adds one record to a form. Root and HSE only (middleware: /api/forms needs manage_forms;
// checked again here, and the database policy checks a third time).
const bad = (error, status = 400, extra = {}) => Response.json({ error, ...extra }, { status });

export async function POST(request, { params }) {
  const form = formBySlug(params.form);
  if (!form) return bad("Unknown form.", 404);
  const viewer = await getViewer();
  if (!viewer) return bad("Not authenticated.", 401);
  if (!can(viewer.role, "manage_forms")) return bad("Not authorized.", 403);

  const body = await request.json().catch(() => null);
  if (!body) return bad("Could not read the request.");

  const supabase = getSupabase();
  const { lists, error: listError } = await fetchFormLists(supabase, listKeysOf(form));
  if (listError) return bad("The lists could not be read. Please try again.", 500);

  const { errors, data } = validateRecord(form, body, { lists });
  let project = { name: "", job: "" };
  if (form.hasProject) {
    const p = await resolveProject(supabase, body.project);
    if (p.error) errors.project = p.error;
    else project = p;
  }
  if (Object.keys(errors).length) return bad(firstError(errors), 400, { errors });

  const { data: row, error } = await supabase
    .from("form_records")
    .insert({
      form_key: form.key,
      form_rev: form.rev || "",
      project_name: project.name,
      project_job: project.job,
      data,
      created_by: viewer.name,
      updated_by: viewer.name,
    })
    .select("id")
    .single();
  if (error) {
    const message = dbMessage(error, form);
    if (message) return bad(message, error.code === "23505" ? 409 : 403);
    console.error("Adding a form record failed:", error);
    return bad("Could not save. Please try again.", 500);
  }
  return Response.json({ ok: true, id: row.id });
}
