// sheet-sync/Code.gs (the Apps Script) run against a fake spreadsheet.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const colName = (c) => { let s = ""; c++; while (c) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; };
const parseA1 = (a1) => { const m = /^([A-Z]+)(\d+)$/.exec(a1); let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; return [Number(m[2]), c]; };

class Sheet {
  constructor(name, values = [], formulas = {}) { this.name = name; this.v = values.map((r) => [...r]); this.f = formulas; }
  getName() { return this.name; }
  width() { return Math.max(1, ...this.v.map((r) => r.length)); }
  getLastRow() { let n = this.v.length; while (n && this.v[n - 1].every((x) => x === "")) n--; return n; }
  getLastColumn() { return this.width(); }
  getMaxRows() { return 1000; }
  getDataRange() { return this.getRange(1, 1, Math.max(this.getLastRow(), 1), this.width()); }
  getRange(r, c, nr = 1, nc = 1) { if (typeof r === "string") { const [a, b] = r.includes(":") ? [r.split(":")[0], r.split(":")[1]] : [r, r]; const [r1, c1] = parseA1(a); const [r2, c2] = parseA1(b); return new Range(this, r1, c1, r2 - r1 + 1, c2 - c1 + 1); } return new Range(this, r, c, nr, nc); }
  insertSheet() {}
  setFrozenRows() {}
  get(r, c) { return this.v[r - 1]?.[c - 1] ?? ""; }
  set(r, c, x) { while (this.v.length < r) this.v.push([]); const row = this.v[r - 1]; while (row.length < c) row.push(""); row[c - 1] = x; }
}
class Range {
  constructor(s, r, c, nr, nc) { Object.assign(this, { s, r, c, nr, nc }); }
  getValues() { return Array.from({ length: this.nr }, (_, i) => Array.from({ length: this.nc }, (_, j) => this.s.get(this.r + i, this.c + j))); }
  getFormulas() { return Array.from({ length: this.nr }, (_, i) => Array.from({ length: this.nc }, (_, j) => this.s.f[`${this.r + i},${this.c + j}`] || "")); }
  getValue() { return this.s.get(this.r, this.c); }
  getFormula() { return this.s.f[`${this.r},${this.c}`] || ""; }
  setValue(x) { this.s.set(this.r, this.c, x); return this; }
  setValues(rows) { rows.forEach((row, i) => row.forEach((x, j) => this.s.set(this.r + i, this.c + j, x))); return this; }
  setFontWeight() { return this; }
  getA1Notation() { return colName(this.c - 1) + this.r; }
  getNumRows() { return this.nr; }
  getNumColumns() { return this.nc; }
  getSheet() { return this.s; }
}

const sheets = {
  INVOICES: new Sheet("INVOICES", [
    ["INVOICES"], ["Fill the blue cells."], [],
    ["Invoice Number", "Invoice Date", "Client", "Sales", "Status"],
    ["INV-1", new Date("2026-11-24T00:00:00Z"), "Client A", 100, "Paid"],
    ["", "", "", "", "Unpaid"],
  ], { "5,5": "=IF(...)", "6,5": "=IF(...)", "7,5": "=IF(...)", "8,5": "=IF(...)", "9,5": "=IF(...)", "5,3": "=HYPERLINK(...)" }),
  // a side table (freelancer list) to the right of the main table, after a blank column
  FREELANCERS: new Sheet("FREELANCERS", [
    ["FREELANCERS"], [], [],
    ["Freelancer ID", "Amount", "", "Freelancer ID", "Name"],
    ["FR-1", 300, "", "FR-1", "Ali"],
    ["", "", "", "FR-2", "Sara"],
  ]),
  DASHBOARD: new Sheet("DASHBOARD", [[], [], [], ["", "PERIOD", 2026, "Month", "All Year"]]),
  LISTS: new Sheet("LISTS", [[], [], [], ...["All Year", "January", "February"].map((m, i) => { const r = Array(29).fill(""); r[27] = m; r[28] = 2025 + i; return r; })]),
  CONTROL: new Sheet("CONTROL", [["CONTROL"], [], [], ["#", "Check", "Result"], [1, "Balanced?", "OK"]]),
};
const book = {
  getName: () => "Test book",
  getSpreadsheetTimeZone: () => "Asia/Riyadh",
  getSheetByName: (n) => sheets[n] || null,
  insertSheet: (n) => (sheets[n] = new Sheet(n)),
};
const ctx = {
  SpreadsheetApp: { getActiveSpreadsheet: () => book },
  ContentService: { MimeType: { JSON: "json" }, createTextOutput: (s) => ({ setMimeType: () => JSON.parse(s) }) },
  Utilities: { formatDate: (d) => d.toISOString().slice(0, 10) },
  LockService: { getDocumentLock: () => ({ waitLock() {}, releaseLock() {} }) },
};
vm.createContext(ctx);
// a Date made inside the script's realm, as Apps Script returns it
sheets.INVOICES.v[4][1] = vm.runInContext('new Date("2026-11-24T00:00:00Z")', ctx);
vm.runInContext(readFileSync(new URL("../sheet-sync/Code.gs", import.meta.url), "utf8").replace("__PLANC_TOKEN__", "secret"), ctx);
const post = (body) => ctx.doPost({ postData: { contents: JSON.stringify({ token: "secret", ...body }) } });

assert.equal(ctx.doPost({ postData: { contents: JSON.stringify({ token: "nope", action: "ping" }) } }).error, "unauthorized");
assert.equal(post({ action: "ping" }).title, "Test book");

const r = post({ action: "read" });
assert.equal(r.ok, true);
assert.equal(r.sheets.INVOICES.values[4][1], "2026-11-24", "dates come back as yyyy-MM-dd");
assert.deepEqual(r.sheets.INVOICES.formulaCols, [4], "Status is a formula column; one typed HYPERLINK does not lock Client");
assert.equal(r.sheets.INVOICES.width, 5);
assert.equal(r.sheets.FREELANCERS.width, 2, "side table is not part of the main block");
assert.equal(r.script, 2);
assert.equal(r.sheets.CONTROL.values.length, 5);
assert.equal(r.version, 0);

// append fills the first empty input row (row 6), never the formula column
const a = post({ action: "append", sheet: "INVOICES", values: { "Invoice Number": "INV-2", Client: "Client B", Sales: 50 }, by: "Hesham" });
assert.equal(a.row, 6);
assert.equal(sheets.INVOICES.get(6, 1), "INV-2");
assert.equal(a.version, 3, "three cells logged");
assert.equal(post({ action: "update", sheet: "INVOICES", row: 6, values: { Status: "Paid" } }).error, "formula-column: Status");
assert.equal(post({ action: "update", sheet: "CONTROL", row: 5, values: { Result: "x" } }).error, "read-only-sheet");
assert.equal(post({ action: "update", sheet: "INVOICES", row: 3, values: { Sales: 1 } }).error, "bad-row");
assert.equal(post({ action: "update", sheet: "INVOICES", row: 6, values: { Sales: 75 } }).version, 4);
assert.equal(sheets.INVOICES.get(6, 4), 75);

// period goes to DASHBOARD C4/E4 and is checked against LISTS
assert.equal(post({ action: "period", year: 2026, month: "February" }).ok, true);
assert.equal(sheets.DASHBOARD.get(4, 5), "February");
assert.equal(post({ action: "period", year: 2026, month: "Smarch" }).error, "bad-period");

// typed edits are logged by onEdit and come back as changes
ctx.onEdit({ range: sheets.INVOICES.getRange(5, 4), oldValue: 100, value: 120, user: { getEmail: () => "" } });
const ch = post({ action: "changes", since: 4 });
assert.equal(ch.version, 7);
assert.deepEqual(ch.changes.map((c) => c.id), [5, 6, 7]);
assert.equal(ch.changes[2].source, "sheet");
assert.equal(ch.changes[2].cell, "D5");
assert.equal(post({ action: "changes", since: 7 }).changes.length, 0);

// side-table values do not make a row look used
const fr = post({ action: "append", sheet: "FREELANCERS", values: { "Freelancer ID": "FR-2", Amount: 120 } });
assert.equal(fr.row, 6);
assert.equal(post({ action: "update", sheet: "FREELANCERS", row: 6, values: { Name: "x" } }).error, "unknown-column: Name");

// ALERTS sheet is created on first use
assert.equal(post({ action: "append", sheet: "ALERTS", values: { Title: "سداد إيجار", Type: "سداد" } }).row, 5);
assert.equal(sheets.ALERTS.get(4, 2), "Title");

console.log("sheet sync ok");
