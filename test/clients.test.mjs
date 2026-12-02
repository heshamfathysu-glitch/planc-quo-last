import assert from "node:assert/strict";
import { paymentTotals, sessionsOf, monthGrid, photographerList, upcoming, mapsHref, addDays, arDate } from "../src/lib/clients.js";

const c = {
  agreed: "5000",
  payments: [{ id: "a", amount: 2000 }, { id: "b", amount: "1,000" }],
  sessionsPlanned: "4",
  appointments: [
    { id: "s2", type: "shoot", date: "2026-12-10", done: false },
    { id: "m1", type: "meeting", date: "2026-12-03" },
    { id: "s1", type: "shoot", date: "2026-12-05", time: "10:00", done: true },
  ],
};
assert.deepEqual(paymentTotals(c), { agreed: 5000, paid: 3000, remaining: 2000, over: 0 });
assert.equal(paymentTotals({ agreed: 100, payments: [{ amount: 150 }] }).over, 50);
const s = sessionsOf(c);
assert.deepEqual(s.list.map((a) => [a.id, a.n]), [["s1", 1], ["s2", 2]]);
assert.equal(s.done, 1); assert.equal(s.booked, 2); assert.equal(s.left, 2);

// December 2026 starts on a Tuesday: Sat-first grid has 3 lead days
const g = monthGrid(2026, 11);
assert.equal(g.length, 42);
assert.equal(g[0].iso, "2026-11-28");
assert.equal(g[3].iso, "2026-12-01");
assert.equal(g[3].inMonth, true);

assert.equal(photographerList([])[0].name, "هشام");
assert.equal(photographerList([{ id: "x", name: "أحمد" }, { id: "hesham", name: "هشام", phone: "05" }]).length, 2);
assert.equal(photographerList([{ id: "x", name: "أحمد" }])[0].id, "hesham");

const up = upcoming([{ id: "c1", name: "ن", ...c }], "2026-12-04", 30);
assert.deepEqual(up.map((a) => a.id), ["s2"]);
assert.equal(addDays("2026-12-31", 1), "2027-01-01");
assert.equal(arDate("2026-12-05"), "سبت 5 ديسمبر 2026");
assert.equal(mapsHref("https://maps.app.goo.gl/x"), "https://maps.app.goo.gl/x");
assert.ok(mapsHref("الرياض").includes("query="));
console.log("clients ok");
