// Fills a Word template (a .docx with {{TOKENS}}) for a register form. A .docx is a zip of
// XML files, so this edits word/document.xml directly (JSZip opens and closes the zip);
// the logo, header, footer, fonts and borders of the official form stay exactly as they are.
//
// The template holds two example table rows:
//   - a "data" row that has {{TAG}} in it (copied once per record), and
//   - a "blank" row that only has {{SNO}} (copied to fill the table up to minRows, so the
//     printed form keeps its numbered empty lines).
// Single tokens elsewhere (for example {{PROJECT}}, {{JOB}}, {{DATE}}) are replaced from `fields`.

import JSZip from "jszip";

const ROW_RE = /<w:tr[ >][\s\S]*?<\/w:tr>/g;

function xmlEscape(text) {
  return String(text ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

const fill = (xml, values) => xml.replace(/\{\{([A-Z]+)\}\}/g, (_, key) => xmlEscape(values[key] ?? ""));

// rows: [{ TAG, TYPE, CAPACITY, LOCATION, CONDITION, REMARKS }, ...]; fields: { PROJECT, JOB, DATE }
export async function fillRegisterDoc({ templateBuffer, fields, rows, minRows = 10 }) {
  const zip = await JSZip.loadAsync(templateBuffer);
  const file = zip.file("word/document.xml");
  if (!file) throw new Error("The template has no word/document.xml.");
  let xml = await file.async("string");

  const found = [...xml.matchAll(ROW_RE)].map((m) => ({ text: m[0], index: m.index }));
  const data = found.find((r) => r.text.includes("{{TAG}}"));
  const blank = found.find((r) => r.text.includes("{{SNO}}") && !r.text.includes("{{TAG}}"));
  if (!data || !blank || data.index > blank.index) throw new Error("The template rows are missing.");

  const out = rows.map((r, i) => fill(data.text, { SNO: i + 1, ...r }));
  for (let i = rows.length; i < minRows; i += 1) out.push(fill(blank.text, { SNO: i + 1 }));

  xml =
    xml.slice(0, data.index) +
    out.join("") +
    xml.slice(data.index + data.text.length, blank.index) +
    xml.slice(blank.index + blank.text.length);
  xml = fill(xml, fields);

  zip.file("word/document.xml", xml);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
