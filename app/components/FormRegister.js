"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "./PageHeader";
import ConfirmDialog from "./ConfirmDialog";
import ChipPicker from "./ChipPicker";
import { locKey } from "../../lib/locationMatch";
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
      {hint && !error && <div className="pform-hint">{hint}</div>}
      {error && <p className="pform-error">{error}</p>}
    </div>
  );
}

const natural = (a, b) => String(a).localeCompare(String(b), "en", { numeric: true, sensitivity: "base" });
const emptyValues = (form) => Object.fromEntries(form.fields.map((f) => [f.key, f.type === "choice" ? f.options[0] : ""]));
const JOB_KEY = "forms-last-job";

// A register: list, search, filter, add / edit form, delete and restore. Values typed once come
// back as tiles (type, capacity, places, tags) because they are read from the records already
// saved. All checks are repeated on the server; this only gives quick messages.
export default function FormRegister({ form, rows, deleted, lists, projects, canManage, canExport, canLists, isRoot, today }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [groupFilter, setGroupFilter] = useState(""); // the main location, when the form has groupBy
  const [mode, setMode] = useState(null); // null | { id: number | null }
  const [values, setValues] = useState(() => emptyValues(form));
  const [project, setProject] = useState("");
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null); // { text, error }
  const [confirm, setConfirm] = useState(null); // the row to delete
  const [exportDate, setExportDate] = useState(today);
  const [job, setJob] = useState("");
  const [added, setAdded] = useState(0); // saved in a row with "Save & add next"
  const topRef = useRef(null);

  const groupBy = form.groupBy;
  const gfield = groupBy ? form.fields.find((f) => f.key === groupBy) : null;

  useEffect(() => {
    try {
      setJob(localStorage.getItem(JOB_KEY) || "");
    } catch {
      /* no storage: the job number is just typed */
    }
  }, []);
  const chooseJob = (v) => {
    setJob(v);
    try {
      localStorage.setItem(JOB_KEY, v);
    } catch {
      /* ignore */
    }
  };

  // ---- what the tiles offer ------------------------------------------------------------
  const counts = useMemo(() => {
    const m = new Map();
    if (groupBy) for (const r of rows) m.set(r.data?.[groupBy], (m.get(r.data?.[groupBy]) || 0) + (r.data?.[groupBy] ? 1 : 0));
    return m;
  }, [rows, groupBy]);
  const groups = useMemo(() => [...counts.keys()].filter(Boolean).sort(natural), [counts]);
  // The Location list: places that already have records first, then the rest.
  const groupOptions = useMemo(
    () => (gfield ? [...(lists[gfield.list] || [])].sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0) || natural(a, b)) : []),
    [gfield, lists, counts]
  );

  // The values already used for a "pick" field, most used first. scope "location" = only those of
  // the chosen main location.
  function pickOptions(f) {
    const tally = new Map();
    for (const r of rows) {
      if (f.scope === "location" && locKey(r.data?.[groupBy]) !== locKey(values[groupBy])) continue;
      const v = String(r.data?.[f.key] || "").trim();
      if (v) tally.set(v, (tally.get(v) || 0) + 1);
    }
    return [...tally.entries()].sort((a, b) => b[1] - a[1] || natural(a[0], b[0])).map(([v]) => v);
  }
  const takenTags = (f) =>
    rows
      .filter((r) => r.id !== mode?.id && (!groupBy || locKey(r.data?.[groupBy]) === locKey(values[groupBy])))
      .map((r) => ({ id: r.id, text: r.data?.[f.key], row: r }))
      .filter((x) => x.text);

  // ---- list ---------------------------------------------------------------------------
  const shown = useMemo(() => {
    const q = query.trim().toUpperCase();
    return rows.filter((r) => {
      if (form.hasProject && projectFilter && r.project_name.toUpperCase() !== projectFilter.toUpperCase()) return false;
      if (groupBy && groupFilter && locKey(r.data?.[groupBy]) !== locKey(groupFilter)) return false;
      if (!q) return true;
      return [r.project_name, ...Object.values(r.data || {})].some((v) => String(v).toUpperCase().includes(q));
    });
  }, [rows, query, projectFilter, groupFilter, form.hasProject, groupBy]);

  const noProjects = form.hasProject && projects.length === 0;

  function openAdd(keepFrom = null) {
    const base = emptyValues(form);
    if (keepFrom) {
      for (const f of form.fields) if (f.keep) base[f.key] = keepFrom[f.key];
    } else if (groupBy && groupFilter) {
      base[groupBy] = groupFilter;
    }
    setValues(base);
    setProject(form.hasProject ? projectFilter || (projects.length === 1 ? projects[0].name : "") : "");
    setErrors({});
    setMode({ id: null });
    if (!keepFrom) setAdded(0);
  }
  function openEdit(row) {
    setValues({ ...emptyValues(form), ...row.data });
    setProject(row.project_name);
    setErrors({});
    setMode({ id: row.id });
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const closeForm = () => {
    setMode(null);
    setErrors({});
    setAdded(0);
  };
  const setValue = (key, v) => {
    setValues((x) => {
      const next = { ...x, [key]: v };
      // A new main location: the remembered "where exactly" belongs to the old one.
      if (key === groupBy) for (const f of form.fields) if (f.scope === "location") next[f.key] = "";
      return next;
    });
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

  // Adds a place to the Location list (Root only, same as in the permit form).
  async function addLocation(value) {
    const r = await call("/api/lists", "POST", { list: "location", value });
    if (!r.ok) throw new Error(r.error);
    router.refresh();
    return r.data?.value || value;
  }

  async function save(again) {
    if (busy) return;
    // Quick checks the server repeats.
    const quick = {};
    for (const f of form.fields) if (f.required && !String(values[f.key] ?? "").trim()) quick[f.key] = `${f.label} is required.`;
    for (const f of form.fields) {
      if (f.showTaken && values[f.key] && takenTags(f).some((t) => String(t.text).trim().toUpperCase() === String(values[f.key]).trim().toUpperCase())) {
        quick[f.key] = groupBy ? `This tag is already registered in ${values[groupBy]}. Tap it below to edit it.` : "This one already exists.";
      }
    }
    if (form.hasProject && !project) quick.project = "Choose a project.";
    if (Object.keys(quick).length) {
      setErrors(quick);
      setToast({ text: Object.values(quick)[0], error: true });
      return;
    }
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
    const noun = `${form.singular[0].toUpperCase()}${form.singular.slice(1)}`;
    if (again && !editing) {
      setAdded((n) => n + 1);
      setToast({ text: `${noun} added. The next one keeps ${form.fields.filter((f) => f.keep).map((f) => f.label.toLowerCase()).join(", ")}.` });
      openAdd(values);
    } else {
      setMode(null);
      setAdded(0);
      setToast({ text: r.data?.warning || (editing ? "Saved." : `${noun} added.`), error: Boolean(r.data?.warning) });
    }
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
  const summary = (r) => form.columns.slice(0, 2).map((c) => r.data?.[c]).filter(Boolean).join(" · ");

  const jobOptions = useMemo(() => [...new Set(projects.map((p) => p.jobNo).filter(Boolean))], [projects]);
  const exportHref = groupBy
    ? `/api/forms/${form.slug}/export?location=${encodeURIComponent(groupFilter)}&job=${encodeURIComponent(job)}&date=${encodeURIComponent(exportDate)}`
    : `/api/forms/${form.slug}/export?project=${encodeURIComponent(projectFilter)}&date=${encodeURIComponent(exportDate)}`;
  const exportReady = groupBy ? Boolean(groupFilter) : Boolean(projectFilter);
  const showProjectColumn = form.hasProject && !projectFilter;
  const showGroupColumn = groupBy && !groupFilter;
  const columns = showGroupColumn ? [groupBy, ...form.columns] : form.columns;

  function renderField(f) {
    const id = `fm-${f.key}`;
    const v = values[f.key] ?? "";
    const err = errors[f.key];
    if (f.type === "location" || f.type === "list") {
      return (
        <Field key={f.key} id={id} label={f.label} required={f.required} error={err} wide>
          <ChipPicker
            id={id}
            value={v}
            onChange={(x) => setValue(f.key, x)}
            options={groupOptions}
            invalid={Boolean(err)}
            placeholder={`Type a ${f.label.toLowerCase()}, e.g. MPS`}
            allowNew={isRoot}
            onAddNew={isRoot ? addLocation : undefined}
            emptyHint={isRoot ? "The Location list is empty. Type the first location, then tap “Add”." : "No locations have been set up yet. Ask Root to add them."}
          />
          {!isRoot && <p className="pform-hint">Missing a location? Ask Root to add it.</p>}
        </Field>
      );
    }
    if (f.type === "pick") {
      const needsGroup = f.scope === "location" && groupBy && !values[groupBy];
      return (
        <Field key={f.key} id={id} label={f.label} required={f.required} error={err} wide>
          {needsGroup ? (
            <p className="pform-hint">Choose the {label(groupBy).toLowerCase()} first.</p>
          ) : (
            <ChipPicker id={id} value={v} onChange={(x) => setValue(f.key, x)} options={pickOptions(f)} allowNew invalid={Boolean(err)} placeholder={`Type ${f.label.toLowerCase()} or tap a tile`} />
          )}
        </Field>
      );
    }
    if (f.type === "choice") {
      return (
        <Field key={f.key} id={id} label={f.label} required={f.required} error={err}>
          <div className="fm-tiles-row" role="radiogroup" aria-label={f.label}>
            {f.options.map((o) => (
              <button key={o} type="button" role="radio" aria-checked={v === o} className={`fm-tile-btn${v === o ? " is-on" : ""} fm-tile-btn--${f.tones?.[o] || "plain"}`} onClick={() => setValue(f.key, o)}>
                {o}
              </button>
            ))}
          </div>
        </Field>
      );
    }
    const taken = f.showTaken ? takenTags(f) : [];
    return (
      <Field
        key={f.key}
        id={id}
        label={f.label}
        required={f.required}
        error={err}
        hint={
          taken.length > 0 ? (
            <div className="fm-taken">
              <span>{groupBy && values[groupBy] ? `Already in ${values[groupBy]}:` : "Already saved:"}</span>
              {taken.slice(0, 40).map((t) => (
                <button key={t.id} type="button" className="lp-chip" onClick={() => openEdit(t.row)} title="Open this one to edit it">
                  {t.text}
                </button>
              ))}
            </div>
          ) : null
        }
      >
        <input id={id} className="pform-input" type="text" value={v} maxLength={f.max || 120} onChange={(e) => setValue(f.key, e.target.value)} autoComplete="off" />
      </Field>
    );
  }

  return (
    <>
      <div ref={topRef} />
      <PageHeader
        title={form.title}
        crumbs={[{ label: "Dashboard", href: "/" }, { label: "Forms", href: "/forms" }, { label: form.title }]}
        sub={`${form.blurb} ${form.ref !== "Register" ? `Form ${form.ref}.` : ""}`.trim()}
        actions={
          canManage && !mode ? (
            <button type="button" className="btn btn-primary" onClick={() => openAdd()} disabled={noProjects}>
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
        <form
          className="pform fm-form"
          onSubmit={(e) => {
            e.preventDefault();
            save(false);
          }}
          noValidate
        >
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
              {form.fields.map(renderField)}
            </div>
            <div className="pform-actions fm-actions">
              {mode.id == null ? (
                <>
                  <button type="button" className="btn btn-primary" disabled={busy} onClick={() => save(true)}>
                    {busy ? "Saving…" : "Save & add next"}
                  </button>
                  <button type="submit" className="btn" disabled={busy}>
                    Save & close
                  </button>
                </>
              ) : (
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? "Saving…" : "Save"}
                </button>
              )}
              <button type="button" className="btn" onClick={closeForm} disabled={busy}>
                Cancel
              </button>
              {added > 0 && <span className="pform-hint fm-added">{added} added this time{groupBy && values[groupBy] ? ` (last in ${values[groupBy]})` : ""}.</span>}
            </div>
          </div>
        </form>
      )}

      {groupBy && groups.length > 0 && (
        <div className="fm-filterchips" role="group" aria-label={`Show one ${label(groupBy).toLowerCase()}`}>
          <button type="button" className={`fm-chip${!groupFilter ? " is-on" : ""}`} aria-pressed={!groupFilter} onClick={() => setGroupFilter("")}>
            All <span className="fm-chip__n">{rows.length}</span>
          </button>
          {groups.map((g) => (
            <button key={g} type="button" className={`fm-chip${locKey(groupFilter) === locKey(g) ? " is-on" : ""}`} aria-pressed={locKey(groupFilter) === locKey(g)} onClick={() => setGroupFilter(g)}>
              {g} <span className="fm-chip__n">{counts.get(g)}</span>
            </button>
          ))}
        </div>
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
      </div>

      {form.exportable && canExport && (
        <div className="fm-exportbar card">
          {exportReady ? (
            <>
              <div className="pform-field fm-exportbar__job">
                {groupBy && (
                  <>
                    <label htmlFor="fm-job">Job / contract number</label>
                    <ChipPicker id="fm-job" value={job} onChange={chooseJob} options={jobOptions} allowNew placeholder="Type or tap the job number" idleCount={8} />
                  </>
                )}
              </div>
              <div className="pform-field fm-exportbar__date">
                <label htmlFor="fm-date">Form date</label>
                <input id="fm-date" className="pform-input" type="date" value={exportDate} onChange={(e) => setExportDate(e.target.value)} />
              </div>
              <a className="btn btn-primary fm-exportbar__btn" href={exportHref} title="Downloads the list in the official Word form">
                Export {groupBy ? groupFilter : ""} to Word
              </a>
            </>
          ) : (
            <p className="pform-hint fm-exportbar__hint">{groupBy ? `Tap a ${label(groupBy).toLowerCase()} above to export its list to the Word form.` : "Choose a project to export its list."}</p>
          )}
        </div>
      )}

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
                {columns.map((c) => (
                  <th key={c} scope="col">
                    {label(c)}
                  </th>
                ))}
                {canManage && (
                  <th scope="col" className="fm-col-actions">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={r.id}>
                  <td>{i + 1}</td>
                  {showProjectColumn && <td>{r.project_name}</td>}
                  {columns.map((c) => (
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
                  {form.hasProject ? `${r.project_name}: ` : groupBy && r.data?.[groupBy] ? `${r.data[groupBy]}: ` : ""}
                  {summary(r) || "(empty)"}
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
        body={confirm ? `${confirm.data?.[groupBy] ? `${confirm.data[groupBy]}: ` : ""}${summary(confirm)}. It moves to the Deleted list at the bottom of this page, where Root or HSE can restore it.` : ""}
        confirmLabel="Delete"
        danger
        busy={busy}
        onConfirm={remove}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}
