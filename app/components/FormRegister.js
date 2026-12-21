"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "./PageHeader";
import ConfirmDialog from "./ConfirmDialog";
import "./forms.css";

// Defined outside FormRegister on purpose: a component defined inside another is rebuilt on
// every keystroke and the field would lose focus.
function Field({ id, label, required, hint, error, wide, children }) {
  return (
    <div className={`pform-field${wide ? " pform-field--wide" : ""}`}>
      <label htmlFor={id}>
        {label}
        {required && <span className="pform-req"> *</span>}
      </label>
      {children}
      {hint && !error && <p className="pform-hint">{hint}</p>}
      {error && <p className="pform-error">{error}</p>}
    </div>
  );
}

const emptyValues = (form) => Object.fromEntries(form.fields.map((f) => [f.key, f.type === "choice" ? f.options[0] : ""]));

// A register: list, search, project filter, add / edit form, delete and restore.
// All checks are repeated on the server; this only gives quick messages.
export default function FormRegister({ form, rows, deleted, lists, projects, canManage, canExport, canLists, isRoot, today }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [mode, setMode] = useState(null); // null | { id: number | null }
  const [values, setValues] = useState(() => emptyValues(form));
  const [project, setProject] = useState("");
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null); // { text, error }
  const [confirm, setConfirm] = useState(null); // the row to delete
  const [exportDate, setExportDate] = useState(today);

  const shown = useMemo(() => {
    const q = query.trim().toUpperCase();
    return rows.filter((r) => {
      if (form.hasProject && projectFilter && r.project_name.toUpperCase() !== projectFilter.toUpperCase()) return false;
      if (!q) return true;
      return [r.project_name, ...Object.values(r.data || {})].some((v) => String(v).toUpperCase().includes(q));
    });
  }, [rows, query, projectFilter, form.hasProject]);

  const noProjects = form.hasProject && projects.length === 0;

  function openAdd() {
    setValues(emptyValues(form));
    setProject(projectFilter || (projects.length === 1 ? projects[0].name : ""));
    setErrors({});
    setMode({ id: null });
  }
  function openEdit(row) {
    setValues({ ...emptyValues(form), ...row.data });
    setProject(row.project_name);
    setErrors({});
    setMode({ id: row.id });
  }
  const closeForm = () => {
    setMode(null);
    setErrors({});
  };
  const setValue = (key, v) => {
    setValues((x) => ({ ...x, [key]: v }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  async function call(url, method, body) {
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const data = await res.json().catch(() => ({}));
      return res.ok ? { ok: true, data } : { ok: false, error: data.error || "That did not work.", errors: data.errors };
    } catch {
      return { ok: false, error: "Network error. Check your connection and try again." };
    }
  }

  async function save(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setToast(null);
    const body = { ...values, project };
    const editing = mode?.id != null;
    const r = editing ? await call(`/api/forms/${form.slug}/${mode.id}`, "PATCH", { action: "edit", ...body }) : await call(`/api/forms/${form.slug}`, "POST", body);
    setBusy(false);
    if (!r.ok) {
      setErrors(r.errors || {});
      setToast({ text: r.error, error: true });
      return;
    }
    setMode(null);
    setToast({ text: r.data?.warning || (editing ? "Saved." : `${form.singular[0].toUpperCase()}${form.singular.slice(1)} added.`), error: Boolean(r.data?.warning) });
    router.refresh();
  }

  async function remove() {
    if (!confirm || busy) return;
    setBusy(true);
    const r = await call(`/api/forms/${form.slug}/${confirm.id}`, "DELETE");
    setBusy(false);
    setConfirm(null);
    setToast(r.ok ? { text: "Deleted. You can restore it from the Deleted list below." } : { text: r.error, error: true });
    if (r.ok) router.refresh();
  }

  async function restore(row) {
    if (busy) return;
    setBusy(true);
    const r = await call(`/api/forms/${form.slug}/${row.id}`, "PATCH", { action: "restore" });
    setBusy(false);
    setToast(r.ok ? { text: "Restored." } : { text: r.error, error: true });
    if (r.ok) router.refresh();
  }

  const label = (key) => form.fields.find((f) => f.key === key)?.label || key;
  const cell = (row, key) => {
    const f = form.fields.find((x) => x.key === key);
    const v = row.data?.[key] ?? "";
    if (f?.badges && v) return <span className={`badge ${f.badges[v] || ""}`}>{v}</span>;
    return v || <span className="fm-dash">-</span>;
  };

  const exportHref = `/api/forms/${form.slug}/export?project=${encodeURIComponent(projectFilter)}&date=${encodeURIComponent(exportDate)}`;
  const showProjectColumn = form.hasProject && !projectFilter;

  return (
    <>
      <PageHeader
        title={form.title}
        crumbs={[{ label: "Dashboard", href: "/" }, { label: "Forms", href: "/forms" }, { label: form.title }]}
        sub={`${form.blurb} ${form.ref !== "Register" ? `Form ${form.ref}.` : ""}`.trim()}
        actions={
          canManage && !mode ? (
            <button type="button" className="btn btn-primary" onClick={openAdd} disabled={noProjects}>
              + Add {form.singular}
            </button>
          ) : null
        }
      />

      {toast && (
        <div className={`notice ${toast.error ? "notice--danger" : "notice--ok"}`} role="status">
          {toast.text}
        </div>
      )}

      {noProjects && (
        <div className="notice">
          There is no project yet. <Link href="/forms/project">Add a project first</Link>, then come back.
        </div>
      )}

      {mode && (
        <form className="pform fm-form" onSubmit={save} noValidate>
          <div className="pform-card fm-card">
            <h2 className="pform-title">{mode.id != null ? `Edit ${form.singular}` : `Add ${form.singular}`}</h2>
            <div className="pform-grid">
              {form.hasProject && (
                <Field id="fm-project" label="Project" required error={errors.project}>
                  <select id="fm-project" className="pform-input" value={project} onChange={(e) => { setProject(e.target.value); setErrors((x) => ({ ...x, project: undefined })); }}>
                    <option value="">Select…</option>
                    {project && !projects.some((p) => p.name.toUpperCase() === project.toUpperCase()) && <option value={project}>{project} (saved before)</option>}
                    {projects.map((p) => (
                      <option key={p.id} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {form.fields.map((f) => {
                const id = `fm-${f.key}`;
                const v = values[f.key] ?? "";
                if (f.type === "list") {
                  const items = lists[f.list] || [];
                  const old = v && !items.some((x) => x.toUpperCase() === String(v).toUpperCase());
                  const empty = items.length === 0 && !v;
                  const who = f.list === "location" ? "Ask Root to add locations on the Dropdown lists page." : canLists ? "Add values on the Dropdown lists page." : "Ask Root or HSE to add values on the Dropdown lists page.";
                  return (
                    <Field key={f.key} id={id} label={f.label} required={f.required} error={errors[f.key]} hint={empty ? <>This list is empty. {canLists && f.list !== "location" ? <Link href="/lists">Add values</Link> : who}</> : null}>
                      <select id={id} className="pform-input" value={v} onChange={(e) => setValue(f.key, e.target.value)}>
                        <option value="">Select…</option>
                        {old && <option value={v}>{v} (saved before)</option>}
                        {items.map((x) => (
                          <option key={x} value={x}>
                            {x}
                          </option>
                        ))}
                      </select>
                    </Field>
                  );
                }
                if (f.type === "choice") {
                  return (
                    <Field key={f.key} id={id} label={f.label} required={f.required} error={errors[f.key]}>
                      <select id={id} className="pform-input" value={v} onChange={(e) => setValue(f.key, e.target.value)}>
                        {f.options.map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                    </Field>
                  );
                }
                return (
                  <Field key={f.key} id={id} label={f.label} required={f.required} error={errors[f.key]}>
                    <input id={id} className="pform-input" type="text" value={v} maxLength={f.max || 120} onChange={(e) => setValue(f.key, e.target.value)} autoComplete="off" />
                  </Field>
                );
              })}
            </div>
            <div className="pform-actions fm-actions">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? "Saving…" : "Save"}
              </button>
              <button type="button" className="btn" onClick={closeForm} disabled={busy}>
                Cancel
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="fm-toolbar">
        <div className="pform-field fm-toolbar__search">
          <label htmlFor="fm-search">Search</label>
          <input id="fm-search" className="pform-input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type to search…" />
        </div>
        {form.hasProject && (
          <div className="pform-field fm-toolbar__project">
            <label htmlFor="fm-pfilter">Project</label>
            <select id="fm-pfilter" className="pform-input" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {form.exportable && canExport && (
          <div className="fm-export">
            <div className="pform-field">
              <label htmlFor="fm-date">Form date</label>
              <input id="fm-date" className="pform-input" type="date" value={exportDate} onChange={(e) => setExportDate(e.target.value)} />
            </div>
            {projectFilter ? (
              <a className="btn" href={exportHref} title="Downloads the list of this project in the official Word form">
                Export to Word
              </a>
            ) : (
              <button type="button" className="btn" disabled title="Choose a project first">
                Export to Word
              </button>
            )}
          </div>
        )}
      </div>
      {form.exportable && canExport && !projectFilter && <p className="pform-hint fm-hint">Choose a project to export its list.</p>}

      <div className="card table-wrap fm-tablecard">
        {shown.length === 0 ? (
          <p className="empty">
            {rows.length === 0 ? `No ${form.title.toLowerCase()} yet.${canManage && !noProjects ? ` Press “+ Add ${form.singular}”.` : ""}` : "Nothing matches the search."}
          </p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th scope="col">S.No</th>
                {showProjectColumn && <th scope="col">Project</th>}
                {form.columns.map((c) => (
                  <th key={c} scope="col">
                    {label(c)}
                  </th>
                ))}
                {canManage && <th scope="col" className="fm-col-actions">
                  <span className="sr-only">Actions</span>
                </th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={r.id}>
                  <td>{i + 1}</td>
                  {showProjectColumn && <td>{r.project_name}</td>}
                  {form.columns.map((c) => (
                    <td key={c}>{cell(r, c)}</td>
                  ))}
                  {canManage && (
                    <td className="fm-col-actions">
                      <button type="button" className="pform-link" onClick={() => openEdit(r)}>
                        Edit
                      </button>{" "}
                      <button type="button" className="pform-link pform-link--danger" onClick={() => setConfirm(r)}>
                        Delete
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {canManage && deleted.length > 0 && (
        <details className="fm-deleted">
          <summary>Deleted ({deleted.length})</summary>
          <ul>
            {deleted.map((r) => (
              <li key={r.id}>
                <span>
                  {form.hasProject ? `${r.project_name}: ` : ""}
                  {form.columns.slice(0, 2).map((c) => r.data?.[c]).filter(Boolean).join(" · ") || "(empty)"}
                </span>
                <button type="button" className="pform-link" onClick={() => restore(r)} disabled={busy}>
                  Restore
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        title={`Delete this ${form.singular}?`}
        body={confirm ? `${form.columns.slice(0, 2).map((c) => confirm.data?.[c]).filter(Boolean).join(" · ")}. It moves to the Deleted list at the bottom of this page, where Root or HSE can restore it.` : ""}
        confirmLabel="Delete"
        danger
        busy={busy}
        onConfirm={remove}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}
