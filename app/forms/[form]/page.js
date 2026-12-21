import { notFound, redirect } from "next/navigation";
import FormRegister from "../../components/FormRegister";
import { getSupabase } from "../../../lib/db";
import { getViewer } from "../../../lib/viewer";
import { todayOman } from "../../../lib/omanDate";
import { formBySlug, listKeysOf, publicForm } from "../../../lib/forms/registry";
import { fetchFormLists, fetchProjects } from "../../../lib/forms/server";

export const dynamic = "force-dynamic";

// One register: the list of records, with add / edit / delete for Root and HSE.
export default async function FormPage({ params }) {
  const form = formBySlug(params.form);
  if (!form) notFound();
  const viewer = await getViewer();
  if (!viewer?.canViewForms) redirect("/");

  const supabase = getSupabase();
  const [recordsResult, listsResult, projectsResult] = await Promise.all([
    supabase.from("form_records").select("id, project_name, project_job, data, deleted_at").eq("form_key", form.key).order("id", { ascending: true }).limit(5000),
    fetchFormLists(supabase, listKeysOf(form)),
    form.hasProject || form.export ? fetchProjects(supabase) : Promise.resolve({ projects: [], error: null }),
  ]);

  const all = recordsResult.data || [];
  const failed = Boolean(recordsResult.error || listsResult.error || projectsResult.error);
  const strip = (r) => ({ id: r.id, project_name: r.project_name, project_job: r.project_job, data: r.data });

  return (
    <>
      {failed && (
        <div className="notice notice--danger">
          This page could not be read completely. Has <span className="mono">supabase/13-forms.sql</span> been run?
        </div>
      )}
      <FormRegister
        form={publicForm(form)}
        rows={all.filter((r) => !r.deleted_at).map(strip)}
        deleted={viewer.canManageForms ? all.filter((r) => r.deleted_at).map(strip) : []}
        lists={listsResult.lists}
        projects={projectsResult.projects}
        canManage={Boolean(viewer.canManageForms)}
        canExport={Boolean(viewer.canExport)}
        canLists={Boolean(viewer.canManageOptions)}
        isRoot={viewer.role === "root"}
        today={todayOman()}
      />
    </>
  );
}
