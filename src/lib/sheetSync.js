// Link between the site and the PLAN C Google Sheet, through the Apps Script
// web app in sheet-sync/Code.gs. The URL and secret key are saved in Firestore
// access/sheetLink (the team reads it, only the admin changes it), never in the repo.
import { get, put } from "./store.js";
import CODE from "../../sheet-sync/Code.gs?raw";

const DOC = "sheetLink";
export const DEMO = "demo";

export async function getLink() {
  const d = await get("access", DOC);
  return d && d.url ? { url: d.url, token: d.token || "", sheetUrl: d.sheetUrl || "" } : null;
}
export async function saveLink(link, user) {
  return put("access", { id: DOC, url: link.url.trim(), token: link.token.trim(), sheetUrl: (link.sheetUrl || "").trim() }, user);
}

export function newToken() {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
// the script, with the secret key filled in, ready to paste into Apps Script
export const scriptCode = (token) => CODE.replace("__PLANC_TOKEN__", token);

const ERRORS = {
  unauthorized: "المفتاح السري لا يطابق السكربت. انسخ السكربت من جديد والصقه ثم انشره.",
  "bad-period": "الفترة غير موجودة في قائمة الملف.",
  "read-only-sheet": "هذه الورقة للعرض فقط.",
  "missing-sheet": "الورقة غير موجودة في الملف.",
  "bad-row": "رقم الصف غير صحيح.",
};
export function syncError(e) {
  const m = String(e?.message || e);
  const key = Object.keys(ERRORS).find((k) => m.startsWith(k));
  if (key) return ERRORS[key];
  if (m.startsWith("formula-column")) return "هذه الخانة محسوبة بمعادلة في الملف ولا تُعدّل.";
  if (m.startsWith("unknown-column")) return "عمود غير موجود في الملف: " + m.split(": ")[1];
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "تعذر الوصول إلى السكربت. تأكد من الرابط وأن النشر متاح لـ Anyone.";
  return "تعذر الاتصال بالملف: " + m;
}

// One request. POST with a text body: a "simple" request, so no CORS preflight.
export async function call(link, action, payload = {}) {
  if (link.url === DEMO) return demoCall(action, payload);
  const r = await fetch(link.url, { method: "POST", body: JSON.stringify({ token: link.token, action, ...payload }), redirect: "follow" });
  let j;
  try { j = await r.json(); } catch { throw new Error(r.ok ? "الرد ليس JSON: تأكد أن الرابط ينتهي بـ /exec" : `HTTP ${r.status}`); }
  if (!j.ok) throw new Error(j.error || "error");
  return j;
}

// ------------------------------------------------------------------ demo
let demo = null;
async function demoCall(action, payload) {
  const { demoBook, demoChanges, demoInputs } = await import("../data/financeDemo.js");
  demo ||= { period: { year: 2026, month: "All Year" }, changes: [...demoChanges], inputs: demoInputs() };
  const version = () => demo.changes.length;
  const log = (sheet, cell, old, val) => demo.changes.push({ id: version() + 1, at: new Date().toISOString(), by: payload.by || "", sheet, cell, old, val, source: "site" });
  if (action === "ping") return { ok: true, title: "PLAN C (بيانات تجريبية)", version: version(), script: 2 };
  if (action === "read") return { ok: true, title: "PLAN C (بيانات تجريبية)", version: version(), script: 2, readAt: new Date().toISOString(), sheets: demoBook(demo.period, demo.inputs) };
  if (action === "changes") return { ok: true, version: version(), changes: demo.changes.filter((c) => c.id > (payload.since || 0)) };
  if (action === "period") {
    demo.period = { year: Number(payload.year), month: payload.month };
    log("DASHBOARD", "E4", "", payload.month);
    return { ok: true, version: version() };
  }
  if (action === "update" || action === "append") {
    const sh = demo.inputs[payload.sheet];
    if (!sh) throw new Error("read-only-sheet");
    const head = sh.values[sh.headerRow - 1];
    const row = action === "append" ? sh.values.length + 1 : Number(payload.row);
    if (!sh.values[row - 1]) sh.values[row - 1] = head.map(() => "");
    for (const [k, v] of Object.entries(payload.values || {})) {
      const c = head.indexOf(k);
      if (c < 0) throw new Error("unknown-column: " + k);
      if (sh.formulaCols.includes(c)) throw new Error("formula-column: " + k);
      log(payload.sheet, String.fromCharCode(65 + c) + row, sh.values[row - 1][c], v);
      sh.values[row - 1][c] = v;
    }
    return { ok: true, row, version: version() };
  }
  throw new Error("unknown-action");
}
