/**
 * PLAN C · Google Sheet link for the web app's finance dashboard (اللوحة المالية).
 *
 * Paste this file into the spreadsheet: Extensions → Apps Script → Code.gs,
 * then Deploy → New deployment → Web app (Execute as: Me · Who has access: Anyone).
 * Copy the web app URL into the site: لوحة التحكم → ربط Google Sheet.
 *
 * The site copies this file with your secret key already filled in below.
 * Every request must carry that key, or the script answers "unauthorized".
 * The script writes only into cells without a formula (the blue input cells),
 * and only on the input sheets listed in INPUT_SHEETS.
 */
const TOKEN = "__PLANC_TOKEN__";
const SCRIPT_VERSION = 2;

// sheets the dashboard may read (report sheets are read-only)
const READ_SHEETS = [
  "DASHBOARD", "MONTHLY SUMMARY", "ACCOUNTS RECEIVABLE", "ACCOUNTS PAYABLE",
  "PROJECT PROFITABILITY", "CONTROL", "VAT RETURN", "SETTINGS", "LISTS",
  "CLIENTS", "PROJECTS", "INVOICES", "PAYMENTS", "EXPENSES", "FREELANCERS",
  "OWNER MONEY", "EMPLOYEES", "ADVANCES", "PAYROLL REGISTER", "DRAFT EXPENSES", "ALERTS",
];
// sheets the site may write rows into: name → header row (1-based)
const INPUT_SHEETS = {
  CLIENTS: 4, PROJECTS: 4, INVOICES: 4, PAYMENTS: 4, EXPENSES: 4, FREELANCERS: 4,
  "OWNER MONEY": 4, EMPLOYEES: 4, ADVANCES: 5, "DRAFT EXPENSES": 4, ALERTS: 4,
};
const LOG_SHEET = "CHANGE LOG";
const LOG_HEAD = ["Time", "By", "Sheet", "Cell", "Old value", "New value", "Source"];
const ALERT_HEAD = ["Alert ID", "Title", "Type", "Amount", "Due Date", "Repeat", "Status", "Notes", "Created"];

function doGet() {
  return out({ ok: true, app: "PLAN C sheet link", hint: "use POST" });
}

function doPost(e) {
  let req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || "{}"); } catch (err) { return out({ ok: false, error: "bad-request" }); }
  if (!TOKEN || TOKEN.indexOf("__PLANC") === 0 || req.token !== TOKEN) return out({ ok: false, error: "unauthorized" });
  try {
    switch (req.action) {
      case "ping": return out({ ok: true, title: book().getName(), version: version(), script: SCRIPT_VERSION });
      case "read": return out(read(req.sheets));
      case "changes": return out(changes(Number(req.since) || 0));
      case "update": return out(locked(() => update(req)));
      case "append": return out(locked(() => append(req)));
      case "period": return out(locked(() => period(req)));
      default: return out({ ok: false, error: "unknown-action" });
    }
  } catch (err) {
    return out({ ok: false, error: String((err && err.message) || err) });
  }
}

// Simple trigger: every edit typed in the sheet is logged, so the site can show it.
function onEdit(e) {
  if (!e || !e.range) return;
  const sh = e.range.getSheet();
  if (sh.getName() === LOG_SHEET) return;
  const single = e.range.getNumRows() === 1 && e.range.getNumColumns() === 1;
  log_([{
    by: (e.user && e.user.getEmail && e.user.getEmail()) || "",
    sheet: sh.getName(),
    cell: e.range.getA1Notation(),
    old: single ? e.oldValue : "",
    val: single ? e.value : "(عدة خلايا)",
    source: "sheet",
  }]);
}

// ------------------------------------------------------------------ read
function read(names) {
  const want = Array.isArray(names) && names.length ? names.filter((n) => READ_SHEETS.indexOf(n) >= 0) : READ_SHEETS;
  const tz = book().getSpreadsheetTimeZone();
  const sheets = {};
  want.forEach((name) => {
    const sh = book().getSheetByName(name);
    if (!sh) return;
    const range = sh.getDataRange();
    const values = trim_(range.getValues()).map((row) => row.map((v) => cell_(v, tz)));
    const item = { values };
    const head = INPUT_SHEETS[name];
    if (head && values.length >= head) {
      item.headerRow = head;
      item.width = blockWidth_(values[head - 1]);
      item.formulaCols = formulaCols_(sh, head, item.width);
    }
    sheets[name] = item;
  });
  return { ok: true, title: book().getName(), version: version(), script: SCRIPT_VERSION, readAt: new Date().toISOString(), sheets };
}

// the main table: columns up to the first blank or repeated header
// (some sheets keep a side table to the right, e.g. the freelancer list)
function blockWidth_(headers) {
  const seen = {};
  for (let i = 0; i < headers.length; i++) {
    const h = String(headers[i]).trim();
    if (!h || seen[h]) return i;
    seen[h] = true;
  }
  return headers.length;
}

// columns filled down with a formula: the site never writes there.
// A column counts when the formula sits in most of the first rows (a single
// typed HYPERLINK in a notes cell does not lock the column).
function formulaCols_(sh, head, width) {
  const n = Math.max(1, Math.min(5, sh.getMaxRows() - head));
  const f = sh.getRange(head + 1, 1, n, width).getFormulas();
  const cols = [];
  for (let c = 0; c < width; c++) {
    let k = 0;
    for (let r = 0; r < n; r++) if (f[r][c]) k++;
    if (k > n / 2) cols.push(c);
  }
  return cols;
}

function cell_(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, "yyyy-MM-dd");
  return v;
}

function trim_(values) {
  let last = values.length - 1;
  while (last >= 0 && values[last].every((v) => v === "" || v === null)) last--;
  return values.slice(0, last + 1);
}

// --------------------------------------------------------------- changes
function changes(since) {
  const sh = book().getSheetByName(LOG_SHEET);
  const v = version();
  if (!sh || v <= since) return { ok: true, version: v, changes: [] };
  // change id N sits on row N + 1 (row 1 is the header); send the last 50 at most
  const first = Math.max(since + 1, v - 49);
  const rows = sh.getRange(first + 1, 1, v - first + 1, LOG_HEAD.length).getValues();
  const tz = book().getSpreadsheetTimeZone();
  return {
    ok: true,
    version: v,
    changes: rows.map((r, i) => ({
      id: first + i,
      at: r[0] instanceof Date ? r[0].toISOString() : String(r[0]),
      by: String(r[1] || ""), sheet: String(r[2] || ""), cell: String(r[3] || ""),
      old: cell_(r[4], tz), val: cell_(r[5], tz), source: String(r[6] || ""),
    })),
  };
}

function version() {
  const sh = book().getSheetByName(LOG_SHEET);
  return sh ? Math.max(sh.getLastRow() - 1, 0) : 0;
}

// ----------------------------------------------------------------- write
function update(req) {
  const sh = inputSheet_(req.sheet);
  const head = INPUT_SHEETS[req.sheet];
  const row = Number(req.row);
  if (!(row > head) || row > sh.getMaxRows()) throw new Error("bad-row");
  return { ok: true, row, version: write_(sh, head, row, req.values || {}, req.by) };
}

function append(req) {
  const sh = inputSheet_(req.sheet);
  const head = INPUT_SHEETS[req.sheet];
  const width = blockWidth_(sh.getRange(head, 1, 1, sh.getLastColumn()).getValues()[0]);
  const headers = sh.getRange(head, 1, 1, width).getValues()[0];
  const formulas = formulaCols_(sh, head, width);
  const last = Math.max(sh.getLastRow(), head);
  const block = last > head ? sh.getRange(head + 1, 1, last - head, width).getValues() : [];
  // first row whose input cells are all empty (formula columns may be filled down)
  let row = last + 1;
  for (let i = 0; i < block.length; i++) {
    const empty = block[i].every((v, c) => formulas.indexOf(c) >= 0 || headers[c] === "" || v === "" || v === null);
    if (empty) { row = head + 1 + i; break; }
  }
  return { ok: true, row, version: write_(sh, head, row, req.values || {}, req.by) };
}

function write_(sh, head, row, values, by) {
  const width = blockWidth_(sh.getRange(head, 1, 1, sh.getLastColumn()).getValues()[0]);
  const headers = sh.getRange(head, 1, 1, width).getValues()[0].map((h) => String(h).trim());
  const entries = [];
  Object.keys(values).forEach((key) => {
    const c = headers.indexOf(String(key).trim());
    if (c < 0) throw new Error("unknown-column: " + key);
    const cell = sh.getRange(row, c + 1);
    if (cell.getFormula()) throw new Error("formula-column: " + key);
    entries.push({ cell, val: values[key] });
  });
  const logs = entries.map(({ cell, val }) => {
    const old = cell.getValue();
    cell.setValue(val === null || val === undefined ? "" : val);
    return { by: String(by || "الموقع"), sheet: sh.getName(), cell: cell.getA1Notation(), old, val, source: "site" };
  });
  log_(logs);
  return version();
}

// DASHBOARD period: year in C4, month (or "All Year") in E4
function period(req) {
  const sh = book().getSheetByName("DASHBOARD");
  const lists = book().getSheetByName("LISTS");
  const months = lists.getRange("AB4:AB16").getValues().map((r) => String(r[0]));
  const years = lists.getRange("AC4:AC11").getValues().map((r) => String(r[0]));
  const y = String(req.year), m = String(req.month);
  if (years.indexOf(y) < 0 || months.indexOf(m) < 0) throw new Error("bad-period");
  const logs = [["C4", Number(y)], ["E4", m]].map(([a1, val]) => {
    const cell = sh.getRange(a1);
    const old = cell.getValue();
    cell.setValue(val);
    return { by: String(req.by || "الموقع"), sheet: "DASHBOARD", cell: a1, old, val, source: "site" };
  });
  log_(logs);
  return { ok: true, version: version() };
}

function inputSheet_(name) {
  if (!INPUT_SHEETS[name]) throw new Error("read-only-sheet");
  let sh = book().getSheetByName(name);
  if (!sh && name === "ALERTS") sh = makeAlerts_();
  if (!sh) throw new Error("missing-sheet");
  return sh;
}

function makeAlerts_() {
  const sh = book().insertSheet("ALERTS");
  sh.getRange(1, 1).setValue("ALERTS  ·  تنبيهات السداد والتحصيل").setFontWeight("bold");
  sh.getRange(2, 1).setValue("تضاف من الموقع أو هنا مباشرة. Status: Open / Done / Snoozed.");
  sh.getRange(4, 1, 1, ALERT_HEAD.length).setValues([ALERT_HEAD]).setFontWeight("bold");
  sh.setFrozenRows(4);
  return sh;
}

function log_(items) {
  if (!items.length) return;
  let sh = book().getSheetByName(LOG_SHEET);
  if (!sh) {
    sh = book().insertSheet(LOG_SHEET);
    sh.getRange(1, 1, 1, LOG_HEAD.length).setValues([LOG_HEAD]).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  const now = new Date();
  const rows = items.map((x) => [now, x.by || "", x.sheet, x.cell, short_(x.old), short_(x.val), x.source]);
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, LOG_HEAD.length).setValues(rows);
}

function short_(v) {
  if (v === undefined || v === null) return "";
  const s = v instanceof Date ? v : String(v);
  return typeof s === "string" && s.length > 200 ? s.slice(0, 200) + "…" : s;
}

function locked(fn) {
  const lock = LockService.getDocumentLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function book() { return SpreadsheetApp.getActiveSpreadsheet(); }

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
