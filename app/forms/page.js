import Link from "next/link";
import { redirect } from "next/navigation";
import PageHeader from "../components/PageHeader";
import { getSupabase } from "../../lib/db";
import { getViewer } from "../../lib/viewer";
import { FORMS, FORM_GROUPS } from "../../lib/forms/registry";
import "../components/forms.css";

export const dynamic = "force-dynamic";

// The Forms page: one tile per form, grouped. The counts are the records not in the trash.
export default async function FormsPage() {
  const viewer = await getViewer();
  if (!viewer?.canViewForms) redirect("/");

  const supabase = getSupabase();
  const { data, error } = await supabase.from("form_records").select("form_key").is("deleted_at", null).limit(20000);
  const counts = {};
  for (const r of data || []) counts[r.form_key] = (counts[r.form_key] || 0) + 1;

  return (
    <>
      <PageHeader
        title="Forms"
        crumbs={[{ label: "Dashboard", href: "/" }, { label: "Forms" }]}
        sub="Registers and inspections of the site."
      />
      {error && (
        <div className="notice notice--danger">
          The forms could not be read. Has <span className="mono">supabase/13-forms.sql</span> been run?
        </div>
      )}
      {FORM_GROUPS.map((group) => (
        <section key={group.key} className="fm-group" aria-labelledby={`fm-${group.key}`}>
          <h2 className="fm-group__title" id={`fm-${group.key}`}>
            {group.label}
          </h2>
          <div className="fm-tiles">
            {group.forms.map((key) => {
              const form = FORMS[key];
              const n = counts[key] || 0;
              return (
                <Link key={key} href={`/forms/${form.slug}`} className="fm-tile">
                  <span className="fm-tile__title">{form.title}</span>
                  <span className="fm-tile__blurb">{form.blurb}</span>
                  <span className="fm-tile__foot">
                    <span className="fm-tile__ref">{form.ref}</span>
                    <span className="fm-tile__count">{n === 0 ? `No ${form.title.toLowerCase()} yet` : `${n} ${n === 1 ? form.singular : form.title.toLowerCase()}`}</span>
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
