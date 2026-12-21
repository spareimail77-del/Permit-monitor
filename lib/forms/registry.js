// The forms of the Forms area. Each form is described here once: its fields, which
// columns the list shows and (for registers) which Word template the export fills.
// The page, the add / edit form and the server checks are all built from this.
//
// field.type: "text" (free text) | "list" / "location" (a value of a dropdown list from
// permit_options, key in field.list) | "pick" (UPPER CASE text with tiles remembered from
// earlier records) | "choice" (a fixed set in field.options, UPPER CASE).

export const FORMS = {
  project: {
    key: "project",
    slug: "project",
    title: "Projects",
    singular: "project",
    blurb: "Project name and job / contract number. The job number is chosen when you export a list.",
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
    blurb: "List of Fire Extinguisher by location, exported as the official Word form.",
    ref: "IMS-11-03 REV 02",
    rev: "REV 02",
    hasProject: false,
    // The list is filtered and exported per value of this field (the main location).
    groupBy: "location",
    fields: [
      // The main location, from the Location list (the same one the permits use).
      { key: "location", label: "Location", type: "location", list: "location", required: true, keep: true },
      // Where exactly: remembered from earlier entries of the same location.
      { key: "place", label: "Location used", type: "pick", scope: "location", required: true, max: 80 },
      { key: "tag", label: "Identification tag / no", type: "text", required: true, max: 60, showTaken: true },
      // Remembered from all earlier entries: a value typed once comes back as a tile.
      { key: "type", label: "Type of fire extinguisher", type: "pick", required: true, max: 60, keep: true },
      { key: "capacity", label: "Capacity", type: "pick", required: true, max: 60, keep: true },
      {
        key: "condition",
        label: "Condition",
        type: "choice",
        options: ["OK", "NOT OK"],
        required: true,
        keep: true,
        badges: { OK: "badge--OPEN", "NOT OK": "badge--OVERDUE" },
        tones: { OK: "good", "NOT OK": "bad" },
      },
      { key: "remarks", label: "Remarks", type: "text", max: 200 },
    ],
    columns: ["tag", "place", "type", "capacity", "condition", "remarks"],
    export: { template: "fire-extinguisher-list.docx", fileName: "List-of-Fire-Extinguisher" },
  },
};

// What the Forms page and the top bar show, in order.
export const FORM_GROUPS = [{ key: "registers", label: "Registers", forms: ["fire_extinguisher", "project"] }];

export const formBySlug = (slug) => Object.values(FORMS).find((f) => f.slug === slug) || null;

// Every list key the forms use (read once per page).
export const listKeysOf = (form) => [...new Set(form.fields.filter((f) => f.list).map((f) => f.list))];

// What the browser needs of a form (no functions, safe to send to a client component).
export const publicForm = (form) => ({
  key: form.key,
  slug: form.slug,
  title: form.title,
  singular: form.singular,
  blurb: form.blurb,
  ref: form.ref,
  hasProject: form.hasProject,
  groupBy: form.groupBy || null,
  fields: form.fields,
  columns: form.columns,
  exportable: Boolean(form.export),
});
