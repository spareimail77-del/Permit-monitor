// The forms of the Forms area. Each form is described here once: its fields, which
// columns the list shows and (for registers) which Word template the export fills.
// The page, the add / edit form and the server checks are all built from this.
//
// field.type: "text" (free text) | "list" (a dropdown list from permit_options, key in
// field.list) | "choice" (a fixed set in field.options, UPPER CASE).

export const FORMS = {
  project: {
    key: "project",
    slug: "project",
    title: "Projects",
    singular: "project",
    blurb: "Project name and job / contract number. Pick a project on every form.",
    ref: "Register",
    hasProject: false,
    fields: [
      { key: "name", label: "Project name", type: "text", required: true, max: 200 },
      { key: "jobNo", label: "Job / contract number", type: "text", required: true, max: 60 },
    ],
    columns: ["name", "jobNo"],
  },

  fire_extinguisher: {
    key: "fire_extinguisher",
    slug: "fire-extinguisher",
    title: "Fire extinguishers",
    singular: "extinguisher",
    blurb: "List of Fire Extinguisher, exported as the official Word form.",
    ref: "IMS-11-03 REV 02",
    rev: "REV 02",
    hasProject: true,
    // When a project is renamed, the extinguishers of that project follow it.
    followsProject: true,
    fields: [
      { key: "tag", label: "Identification tag / no", type: "text", required: true, max: 60 },
      { key: "type", label: "Type of fire extinguisher", type: "list", list: "fe_type", required: true },
      { key: "capacity", label: "Capacity", type: "list", list: "fe_capacity", required: true },
      { key: "location", label: "Location used", type: "list", list: "location", required: true },
      {
        key: "condition",
        label: "Condition",
        type: "choice",
        options: ["OK", "NOT OK"],
        required: true,
        badges: { OK: "badge--OPEN", "NOT OK": "badge--OVERDUE" },
      },
      { key: "remarks", label: "Remarks", type: "text", max: 200 },
    ],
    columns: ["tag", "type", "capacity", "location", "condition", "remarks"],
    export: { template: "fire-extinguisher-list.docx", fileName: "List-of-Fire-Extinguisher" },
  },
};

// What the Forms page and the top bar show, in order.
export const FORM_GROUPS = [{ key: "registers", label: "Registers", forms: ["fire_extinguisher", "project"] }];

export const formBySlug = (slug) => Object.values(FORMS).find((f) => f.slug === slug) || null;

// Every list key the forms use (read once per page).
export const listKeysOf = (form) => [...new Set(form.fields.filter((f) => f.type === "list").map((f) => f.list))];

// What the browser needs of a form (no functions, safe to send to a client component).
export const publicForm = (form) => ({
  key: form.key,
  slug: form.slug,
  title: form.title,
  singular: form.singular,
  blurb: form.blurb,
  ref: form.ref,
  hasProject: form.hasProject,
  fields: form.fields,
  columns: form.columns,
  exportable: Boolean(form.export),
});
