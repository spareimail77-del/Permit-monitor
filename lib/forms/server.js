// Server-side helpers for the Forms area (reading lists and projects, the project check).
import { oneLine } from "../permitRules";

// The active values of some dropdown lists: { fe_type: [...], location: [...] }.
export async function fetchFormLists(supabase, keys) {
  const lists = Object.fromEntries(keys.map((k) => [k, []]));
  if (keys.length === 0) return { lists, error: null };
  const { data, error } = await supabase
    .from("permit_options")
    .select("list, value")
    .in("list", keys)
    .eq("active", true)
    .order("sort", { ascending: true })
    .order("value", { ascending: true })
    .limit(5000);
  if (error) return { lists, error };
  for (const o of data || []) lists[o.list]?.push(o.value);
  return { lists, error: null };
}

// The projects (not deleted): [{ id, name, jobNo }], by name.
export async function fetchProjects(supabase) {
  const { data, error } = await supabase
    .from("form_records")
    .select("id, data")
    .eq("form_key", "project")
    .is("deleted_at", null)
    .order("id", { ascending: true })
    .limit(2000);
  if (error) return { projects: [], error };
  const projects = (data || []).map((r) => ({ id: r.id, name: r.data?.name || "", jobNo: r.data?.jobNo || "" }));
  projects.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  return { projects, error: null };
}

// The project name chosen on a form -> { name, job } as saved on the record, or { error }.
// A record keeps its own project even if that project was renamed or deleted since.
export async function resolveProject(supabase, rawName, existing = null) {
  const name = oneLine(rawName, 200);
  if (!name) return { error: "Choose a project." };
  if (existing && existing.project_name.toUpperCase() === name.toUpperCase()) {
    return { name: existing.project_name, job: existing.project_job };
  }
  const { projects, error } = await fetchProjects(supabase);
  if (error) return { error: "The projects could not be read. Please try again." };
  const hit = projects.find((p) => p.name.toUpperCase() === name.toUpperCase());
  if (!hit) return { error: "Choose a project from the list." };
  return { name: hit.name, job: hit.jobNo };
}

// A database error -> a message for the person.
export function dbMessage(error, form) {
  if (error?.code === "23505") {
    return form.key === "project"
      ? "A project with this name already exists."
      : "This tag is already in the list for this project.";
  }
  if (error?.code === "42501") return "You are not allowed to do that.";
  if (error?.code === "42P01") return "The forms table is missing. Run supabase/13-forms.sql in Supabase first.";
  return null;
}
