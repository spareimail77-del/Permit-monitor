import { readFile } from "fs/promises";
import path from "path";
import { getSupabase } from "../../../../../lib/db";
import { getViewerStrict as getViewer } from "../../../../../lib/viewer";
import { can } from "../../../../../lib/permissions";
import { todayOman } from "../../../../../lib/omanDate";
import { isValidISODate } from "../../../../../lib/permitRules";
import { formBySlug } from "../../../../../lib/forms/registry";
import { fillRegisterDoc } from "../../../../../lib/forms/docxFill";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const bad = (error, status = 400) => Response.json({ error }, { status });

// Word export of one location's list, in the official form (Root and HSE; middleware checks
// /api/forms, this checks export_data again). ?location=NAME&job=JOB&date=YYYY-MM-DD
// The form's "Name of the Project / Site" line prints the location; the job number is the
// one chosen on the page.
export async function GET(request, { params }) {
  const form = formBySlug(params.form);
  if (!form?.export) return bad("This form has no Word export.", 404);
  const viewer = await getViewer();
  if (!viewer) return bad("Not authenticated.", 401);
  if (!can(viewer.role, "export_data")) return bad("Not authorized.", 403);

  const url = new URL(request.url);
  const locationName = String(url.searchParams.get("location") || "").trim();
  if (!locationName) return bad("Choose a location first.");
  const job = String(url.searchParams.get("job") || "").replace(/\s+/g, " ").trim().slice(0, 60);
  const dateParam = url.searchParams.get("date") || "";
  const date = isValidISODate(dateParam) ? dateParam : todayOman();
  const [y, m, d] = date.split("-");

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("form_records")
    .select("id, data")
    .eq("form_key", form.key)
    .is("deleted_at", null)
    .order("id", { ascending: true })
    .limit(5000);
  if (error) {
    console.error("Form export: reading records failed:", error);
    return bad("The records could not be read.", 500);
  }
  const mine = (data || []).filter((r) => String(r.data?.location || "").toUpperCase() === locationName.toUpperCase());
  const name = mine[0]?.data?.location || locationName.toUpperCase();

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
        LOCATION: r.data?.place,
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
