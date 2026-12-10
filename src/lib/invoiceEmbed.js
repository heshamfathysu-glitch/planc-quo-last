// Invoices exported by the app carry their own data inside the PDF, in the
// document keywords (invisible, no change to the page). The import box in
// the invoice editor reads it back exactly. Kept apart from the PDF reader
// so the PDF engine does not load pdf.js.
const TAG = "planc-invoice:1:";
// the fields an invoice PDF carries back; seller details stay out (the
// editor keeps PLAN C's own details)
const CARRY = ["type", "number", "issueDate", "issueTime", "supplyDate", "subject", "buyer", "txn", "items", "discount", "vatRate", "payMethod", "dueDate", "notes", "paid", "installments"];

const toB64 = (s) => {
  const bytes = new TextEncoder().encode(s);
  let out = "";
  bytes.forEach((b) => { out += String.fromCharCode(b); });
  return btoa(out);
};
const fromB64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

export function embedKeywords(inv) {
  const o = {};
  for (const k of CARRY) if (inv[k] !== undefined) o[k] = inv[k];
  return TAG + toB64(JSON.stringify(o));
}

export function readKeywords(keywords) {
  const s = String(keywords || "").trim();
  if (!s.startsWith(TAG)) return null;
  try {
    const o = JSON.parse(fromB64(s.slice(TAG.length)));
    return { ...o, priceBasis: o.type === "simplified" ? "gross" : "net", exact: true };
  } catch {
    return null;
  }
}

