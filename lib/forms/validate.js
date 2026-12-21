// The checks for one form record, shared by add and edit. Pure function, no database.
// lists: { fe_type: ["CO2", ...], ... } = the active values of each dropdown list.
// existing: the record being edited. A list value it already holds stays allowed even if it
// has been hidden since ("saved before"), exactly like the permit form.
import { oneLine } from "../permitRules";

export function validateRecord(form, body, { lists = {}, existing = null } = {}) {
  const errors = {};
  const data = {};
  for (const f of form.fields) {
    const raw = oneLine(body?.[f.key], f.max || 120);
    const before = String(existing?.data?.[f.key] ?? "");
    if (!raw) {
      if (f.required) errors[f.key] = `${f.label} is required.`;
      data[f.key] = "";
      continue;
    }
    if (f.type === "list" || f.type === "location") {
      const hit = (lists[f.list] || []).find((v) => v.toUpperCase() === raw.toUpperCase());
      if (hit) data[f.key] = hit;
      else if (before && before.toUpperCase() === raw.toUpperCase()) data[f.key] = before;
      else errors[f.key] = `${f.label}: choose a value from the list.`;
    } else if (f.type === "pick") {
      data[f.key] = raw.toUpperCase();
    } else if (f.type === "choice") {
      const hit = f.options.find((o) => o === raw.toUpperCase());
      if (hit) data[f.key] = hit;
      else errors[f.key] = `${f.label}: choose one of ${f.options.join(" / ")}.`;
    } else {
      data[f.key] = raw;
    }
  }
  return { errors, data };
}

export const firstError = (errors) => Object.values(errors)[0] || "Please check the form.";
