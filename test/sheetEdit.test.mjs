// Editing input sheets: columns, locks, drop-downs, next id (made-up data).
import assert from "node:assert/strict";
import { sheetTable, optionsFor, lists, nextId, toCell, fieldKind } from "../src/lib/sheetEdit.js";
import { demoInputs } from "../src/data/financeDemo.js";

const raw = demoInputs();
const t = sheetTable(raw, "INVOICES");
assert.equal(t.rows.length, 2);
assert.equal(t.rows[0]._row, 5, "sheet row numbers start under the header");
assert.equal(t.cols.find((c) => c.h === "Status").locked, true);
assert.equal(t.cols.find((c) => c.h === "Sales").locked, false);
assert.equal(t.cols.find((c) => c.h === "Invoice Date").kind, "date");
assert.equal(t.cols.find((c) => c.h === "Sales").kind, "number");
assert.equal(sheetTable(raw, "EXPENSES").cols.find((c) => c.h === "asset seq").hidden, true);

// a row with only formula values (filled-down helpers) is not a real row
const extra = structuredClone(raw);
extra.INVOICES.values.push(["", "", "", "", "", "", "", "", 0, 0, 0, 0, "", "", ""]);
assert.equal(sheetTable(extra, "INVOICES").rows.length, 2);

// a side table after a blank header is not part of the main block
const side = { FREELANCERS: { headerRow: 4, values: [[], [], [], ["Freelancer ID", "Amount", "", "Freelancer ID", "Name"], ["FR-1", 300, "", "FR-1", "Ali"], ["", "", "", "FR-2", "Sara"]] } };
const ft = sheetTable(side, "FREELANCERS");
assert.equal(ft.cols.length, 2);
assert.equal(ft.rows.length, 1);
assert.deepEqual(optionsFor(side, "FREELANCERS", "Freelancer ID"), ["FR-1", "FR-2"]);

const L = lists(raw);
assert.deepEqual(L["PAYMENT METHOD"], ["Bank Transfer", "Card", "Cash"]);
assert.deepEqual(L["PROJECT STATUS"], ["Planned", "Active", "Completed", "On hold"]);
assert.deepEqual(optionsFor(raw, "INVOICES", "Client", L), ["عميل تجريبي أ", "عميل تجريبي ب", "عميل تجريبي ج"]);
assert.deepEqual(optionsFor(raw, "PAYMENTS", "Invoice Number", L), ["INV-2026-101", "INV-2026-102"]);
assert.equal(optionsFor(raw, "INVOICES", "Invoice Number", L), null, "invoice number is typed on INVOICES");
assert.deepEqual(optionsFor(raw, "CLIENTS", "Status", L), ["Active", "Inactive", "Prospect"]);
assert.deepEqual(optionsFor(raw, "EXPENSES", "Paid?", L), ["YES", "NO"]);

assert.equal(nextId(["INV-2026-001", "INV-2026-005", "INV-2026-003"]), "INV-2026-006");
assert.equal(nextId(["PAY-009"]), "PAY-010");
assert.equal(nextId(["CL-1", "OLD-77", "CL-2"]), "CL-3");
assert.equal(nextId([]), "");

assert.equal(toCell("number", "1,250.5"), 1250.5);
assert.equal(toCell("date", "2026-12-16"), "2026-12-16");
assert.equal(toCell("text", ""), "");
assert.equal(fieldKind("Notes"), "long");
assert.equal(fieldKind("Date / Period"), "text");

console.log("sheet edit ok");
