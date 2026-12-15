"use client";

// "Save & close" of the check-before-closing popup, for ONE permit:
// the filled-in details (holder, issuer, area authority) are saved and the permit is
// closed in ONE server step. Certificate copies are not uploaded here any more; the popup
// only lists them (copies are added in the full edit form).
//
// draft: { values: { holder, issuer, areaAuthority } }
// Returns { ok: true } or { ok: false, error }.
export async function closeWithFixes(permitId, draft) {
  const values = draft?.values || {};

  const fill = {};
  for (const key of ["holder", "issuer", "areaAuthority"]) {
    const v = String(values[key] ?? "").trim();
    if (v) fill[key] = v;
  }

  try {
    const res = await fetch(`/api/permits/${permitId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "close", fill }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error || "The permit could not be closed." };
    return { ok: true };
  } catch {
    return { ok: false, error: "Network error. Check your connection and try again." };
  }
}
