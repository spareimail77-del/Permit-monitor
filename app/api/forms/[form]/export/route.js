import { readFile } from "fs/promises";
import path from "path";
import { getSupabase } from "../../../../../lib/db";
import { getViewerStrict as getViewer } from "../../../../../lib/viewer";
import { can } from "../../../../../lib/permissions";
import { todayOman } from "../../../../../lib/omanDate";
import { isValidISODate } from "../../../../../lib/permitRules";
import { formBySlug } from "../../../../../lib/forms/registry";
import { fetchProjects } from "../../../../../lib/forms/server";
import { fillRegisterDoc } from "../../../../../lib/forms/docxFill";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const bad = (error, status = 400) => Response.json({ error }, { status });

// Word export of one project's list, in the official form (Root and HSE; middleware checks
// /api/forms, this checks export_data again). ?project=NAME&date=YYYY-MM-DD
export async function GET(request, { params }) {
  const form = formBySlug(params.form);
  if (!form?.export) return bad("This form has no Word export.", 404);
  const viewer = await getViewer();
  if (!viewer) return bad("Not authenticated.", 401);
  if (!can(viewer.role, "export_data")) return bad("Not authorized.", 403);

  const url = new URL(request.url);
  const projectName = String(url.searchParams.get("project") || "").trim();
  if (!projectName) return bad("Choose a project first.");
  const dateParam = url.searchParams.get("date") || "";
  const date = isValidISODate(dateParam) ? dateParam : todayOman();
  const [y, m, d] = date.split("-");

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("form_records")
    .select("id, project_name, project_job, data")
    .eq("form_key", form.key)
    .is("deleted_at", null)
    .order("id", { ascending: true })
    .limit(5000);
  if (error) {
    console.error("Form export: reading records failed:", error);
    return bad("The records could not be read.", 500);
  }
  const mine = (data || []).filter((r) => r.project_name.toUpperCase() === projectName.toUpperCase());

  // The job number: from the records, else from the project itself.
  let name = mine[0]?.project_name || projectName;
  let job = mine[0]?.project_job || "";
  if (!mine.length) {
    const { projects } = await fetchProjects(supabase);
    const hit = projects.find((p) => p.name.toUpperCase() === projectName.toUpperCase());
    if (!hit) return bad("Unknown project.", 404);
    name = hit.name;
    job = hit.jobNo;
  }

  let templateBuffer;
  try {
    templateBuffer = await readFile(path.join(process.cwd(), "assets", "templates", form.export.template));
  } catch (e) {
    console.error("Form export: the template could not be read:", e);
    return bad(`The Word template is missing on the server (assets/templates/${form.export.template}).`, 500);
  }

  let file;
  try {
    file = await fillRegisterDoc({
      templateBuffer,
      fields: { PROJECT: name, JOB: job, DATE: `${d}-${m}-${y}` },
      rows: mine.map((r) => ({
        TAG: r.data?.tag,
        TYPE: r.data?.type,
        CAPACITY: r.data?.capacity,
        LOCATION: r.data?.location,
        CONDITION: r.data?.condition,
        REMARKS: r.data?.remarks,
      })),
    });
  } catch (e) {
    console.error("Form export: building the document failed:", e);
    return bad("The Word file could not be built.", 500);
  }

  const safe = name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "project";
  return new Response(file, {
    headers: {
      "Content-Type": DOCX_MIME,
      "Content-Disposition": `attachment; filename="${form.export.fileName}-${safe}-${date}.docx"`,
      "Cache-Control": "no-store",
    },
  });
}
