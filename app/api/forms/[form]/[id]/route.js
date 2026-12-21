import { getSupabase } from "../../../../../lib/db";
import { getViewerStrict as getViewer } from "../../../../../lib/viewer";
import { can } from "../../../../../lib/permissions";
import { FORMS, formBySlug, listKeysOf } from "../../../../../lib/forms/registry";
import { validateRecord, firstError } from "../../../../../lib/forms/validate";
import { dbMessage, fetchFormLists, resolveProject } from "../../../../../lib/forms/server";

// Edit, restore or delete (move to trash) one record. Root and HSE only.
// PATCH body: { action: "edit", ...fields, project } | { action: "restore" }
const bad = (error, status = 400, extra = {}) => Response.json({ error, ...extra }, { status });

async function start(params) {
  const form = formBySlug(params.form);
  if (!form) return { response: bad("Unknown form.", 404) };
  const id = Number(params.id);
  if (!Number.isInteger(id) || id < 1) return { response: bad("Unknown record.", 404) };
  const viewer = await getViewer();
  if (!viewer) return { response: bad("Not authenticated.", 401) };
  if (!can(viewer.role, "manage_forms")) return { response: bad("Not authorized.", 403) };
  const supabase = getSupabase();
  const { data: record, error } = await supabase.from("form_records").select("*").eq("id", id).eq("form_key", form.key).maybeSingle();
  if (error) return { response: bad("Could not read the record. Please try again.", 500) };
  if (!record) return { response: bad("Not found, or not allowed.", 404) };
  return { form, id, viewer, supabase, record };
}

export async function PATCH(request, { params }) {
  const s = await start(params);
  if (s.response) return s.response;
  const { form, id, viewer, supabase, record } = s;
  const body = await request.json().catch(() => null);
  if (!body) return bad("Could not read the request.");

  if (body.action === "restore") {
    if (!record.deleted_at) return bad("This record is not deleted.", 409);
    const { data, error } = await supabase
      .from("form_records")
      .update({ deleted_at: null, deleted_by: null, updated_at: new Date().toISOString(), updated_by: viewer.name })
      .eq("id", id)
      .not("deleted_at", "is", null)
      .select("id");
    if (error) {
      const message = dbMessage(error, form);
      if (message) return bad(message, 409);
      console.error("Restoring a form record failed:", error);
      return bad("Could not restore it. Please try again.", 500);
    }
    if (!data?.length) return bad("Someone else changed this record. Reload the page.", 409);
    return Response.json({ ok: true });
  }

  if (body.action !== "edit") return bad("Unknown action.");
  if (record.deleted_at) return bad("This record is deleted. Restore it first.", 409);

  const { lists, error: listError } = await fetchFormLists(supabase, listKeysOf(form));
  if (listError) return bad("The lists could not be read. Please try again.", 500);
  const { errors, data } = validateRecord(form, body, { lists, existing: record });
  let project = { name: record.project_name, job: record.project_job };
  if (form.hasProject) {
    const p = await resolveProject(supabase, body.project, record);
    if (p.error) errors.project = p.error;
    else project = p;
  }
  if (Object.keys(errors).length) return bad(firstError(errors), 400, { errors });

  const { data: done, error } = await supabase
    .from("form_records")
    .update({ project_name: project.name, project_job: project.job, data, updated_at: new Date().toISOString(), updated_by: viewer.name })
    .eq("id", id)
    .is("deleted_at", null)
    .select("id");
  if (error) {
    const message = dbMessage(error, form);
    if (message) return bad(message, error.code === "23505" ? 409 : 403);
    console.error("Changing a form record failed:", error);
    return bad("Could not save. Please try again.", 500);
  }
  if (!done?.length) return bad("Someone else changed this record. Reload the page.", 409);

  // A renamed project (or a new job number) carries over to its fire extinguishers.
  if (form.key === "project" && (record.data?.name !== data.name || record.data?.jobNo !== data.jobNo)) {
    const followers = Object.values(FORMS).filter((f) => f.followsProject).map((f) => f.key);
    if (followers.length) {
      const { error: syncError } = await supabase
        .from("form_records")
        .update({ project_name: data.name, project_job: data.jobNo })
        .in("form_key", followers)
        .eq("project_name", record.data?.name || "")
        .is("deleted_at", null);
      if (syncError) {
        console.error("Updating the project on its records failed:", syncError);
        return Response.json({ ok: true, warning: "Saved, but the records of this project could not be updated to the new name." });
      }
    }
  }
  return Response.json({ ok: true });
}

export async function DELETE(request, { params }) {
  const s = await start(params);
  if (s.response) return s.response;
  const { form, id, viewer, supabase, record } = s;
  if (record.deleted_at) return bad("This record is already deleted.", 409);

  // A project that still has records cannot be deleted.
  if (form.key === "project") {
    const followers = Object.values(FORMS).filter((f) => f.followsProject).map((f) => f.key);
    const { count, error: countError } = followers.length
      ? await supabase
          .from("form_records")
          .select("id", { count: "exact", head: true })
          .in("form_key", followers)
          .eq("project_name", record.data?.name || "")
          .is("deleted_at", null)
      : { count: 0, error: null };
    if (countError) return bad("Could not check the project. Please try again.", 500);
    if (count > 0) return bad(`This project still has ${count} record${count === 1 ? "" : "s"}. Delete or change those first.`, 409);
  }

  const { data, error } = await supabase
    .from("form_records")
    .update({ deleted_at: new Date().toISOString(), deleted_by: viewer.name })
    .eq("id", id)
    .is("deleted_at", null)
    .select("id");
  if (error) {
    console.error("Deleting a form record failed:", error);
    return bad("Could not delete it. Please try again.", 500);
  }
  if (!data?.length) return bad("Someone else changed this record. Reload the page.", 409);
  return Response.json({ ok: true });
}
