// Finance dashboard: parsing the accounting workbook layout (made-up numbers).
import assert from "node:assert/strict";
import { parseBook, num, pct, table, runway, concentration, health, vatDue, delta } from "../src/lib/finance.js";
import { demoBook } from "../src/data/financeDemo.js";

assert.equal(num("(52,386.31)"), -52386.31);
assert.equal(num("-"), 0);
assert.equal(num("8,682.50"), 8682.5);
assert.equal(num("#N/A"), 0);
assert.equal(num(-3), -3);
assert.equal(pct(0.813), 81.3);
assert.equal(pct("60.8%"), 60.8);

const t = table([["x"], ["A", "B", "", "C"], [1, 2, "", 9], ["", 5]], "A");
assert.deepEqual(t, [{ _row: 3, A: 1, B: 2 }]);

const d = parseBook(demoBook());
assert.equal(d.period.year, "2026");
assert.equal(d.period.month, "All Year");
assert.equal(d.kpi.sales, 48200);
assert.equal(d.kpi.cash, 18450);
assert.equal(d.previous.sales, 41000);
assert.equal(d.monthly.length, 12, "YEAR row is dropped");
assert.equal(d.monthly[10].label, "نوفمبر");
assert.equal(d.receivables.length, 3, "settled invoices are hidden");
assert.equal(d.receivables[0].invoice, "INV-2026-102", "oldest overdue first");
assert.deepEqual(d.ageing.map((a) => a.bucket), ["Current", "1-30", "31-60", "61-90", "90+"]);
assert.equal(d.payables.length, 1);
assert.equal(d.projects.length, 5, "blank #N/A rows are skipped");
assert.equal(d.projects[0].name, "مشروع تجريبي أ");
assert.equal(Math.round(d.projects[4].margin), 42);
assert.equal(d.control.length, 12);
assert.equal(d.expenseCats[0].name, "Salaries & Wages");
assert.equal(d.attention.length, 3);
assert.equal(d.attention[1].status, "error");
assert.equal(d.insights.length, 3);
assert.equal(d.vat.length, 3, "TOTAL row is dropped");
assert.equal(d.totals.biggestClient, "عميل تجريبي أ");
assert.equal(d.settings.vatRegistered, true);

const h = health(d);
assert.equal(h.total, 12);
assert.equal(h.ok, 8);
assert.equal(h.issues.length, 4);

const c = concentration(d);
assert.equal(Math.round(c.share), 55);
assert.equal(c.risky, true);

const r = runway(d);
assert.ok(r.burn > 0 && r.months > 0);

const v = vatDue(d, "2026-12-15");
assert.equal(v.due, "2027-01-31");
assert.equal(v.net, 1380 + 2130 + 1515);
assert.equal(vatDue(d, "2027-02-10").due, "2027-04-30");

assert.equal(delta(110, 100), 10);
assert.equal(delta(5, 0), null);

// a period change in the sheet shows up in the parsed period
assert.equal(parseBook(demoBook({ year: 2026, month: "November" })).period.month, "November");

console.log("finance ok");
