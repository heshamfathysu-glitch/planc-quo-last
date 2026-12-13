// Client management: names, related documents, the account from accounts,
// stage hints, tasks, timeline, filters, and Excel/CSV import-export.
// Made-up names and amounts only.
import assert from "node:assert/strict";
import { newInvoice } from "../src/lib/invoice.js";
import { newEntry } from "../src/lib/accounts.js";
import {
  namesOf, relatedOf, ledgerOf, moneyOf, suggestStage, newTask, taskState, allTasks, openTasks, logActivity, setStage,
  timeline, matches, parseTags, toRow, fromRows, mergeImport, IO_COLUMNS, MAX_ACTIVITY,
} from "../src/lib/crm.js";
import { xlsxBytes } from "../src/lib/xlsx.js";
import { readXlsx } from "../src/lib/xlsxRead.js";
import { CLIENT_TYPES, SECTORS } from "../src/data/catalog.js";

const LISTS = { types: CLIENT_TYPES, sectors: SECTORS };
const seller = { name: "منشأة تجريبية", vat: "300000000000003" };
const client = { id: "c1", name: "عميل أ", brand: "براند أ", aliases: ["شركة أ التجارية", "عميل  أ"], quoteIds: ["q9"], tasks: [], stage: "lead" };
assert.deepEqual(namesOf(client), ["عميل أ", "براند أ", "شركة أ التجارية"]);

const inv1 = { ...newInvoice("plain", [], seller, { number: "INV-1", issueDate: "2026-11-01", dueDate: "2026-11-08", items: [{ title: "تصوير", qty: 1, price: 1000 }], buyer: { name: "عميل أ" } }), id: "i1", status: "issued", paid: 400, paidDate: "2026-11-03" };
const inv2 = { ...newInvoice("plain", [], seller, { number: "INV-2", issueDate: "2026-11-10", dueDate: "2026-11-30", items: [{ title: "فيديو", qty: 1, price: 500 }], buyer: { name: "شركة أ التجارية" } }), id: "i2", status: "issued" };
const other = { ...newInvoice("plain", [], seller, { number: "INV-3", issueDate: "2026-11-10", items: [{ title: "x", qty: 1, price: 50 }], buyer: { name: "عميل ب" } }), id: "i3", status: "issued" };
const entries = [{ ...newEntry("receipt", [], { date: "2026-11-15", partyType: "client", partyName: "براند أ", amount: 100 }), id: "r1" }];
const quotes = [
  { id: "q1", status: "approved", total: 1500, data: { client: "عميل أ", quote_no: "Q-1" }, createdAt: "2026-10-20T10:00:00Z", history: [{ status: "approved", at: "2026-10-25T10:00:00Z" }] },
  { id: "q9", status: "sent", total: 700, data: { client: "اسم مختلف", quote_no: "Q-9" } },
  { id: "q2", status: "sent", total: 900, data: { client: "عميل ب", quote_no: "Q-2" } },
];
const ndas = [{ id: "n1", number: "NDA-1", date: "2026-10-01", client: { name: "براند أ" }, sign: { client: { img: "x", date: "2026-10-02" } } }];
const data = { quotes, invoices: [inv1, inv2, other], ndas, entries };

const rel = relatedOf(client, data);
assert.deepEqual(rel.quotes.map((q) => q.id), ["q1", "q9"]);
assert.deepEqual(rel.invoices.map((i) => i.id), ["i1", "i2"]);
assert.equal(rel.ndas.length, 1);
assert.equal(rel.entries.length, 1);

// account: 1000 + 500 owed, 400 + 100 paid → 1000 left; INV-1's 600 is late on 2026-12-01
const L = ledgerOf(client, data, "2026-12-01");
assert.equal(L.debit, 1500);
assert.equal(L.credit, 500);
assert.equal(L.balance, 1000);
assert.equal(L.rows.at(-1).balance, 1000);
assert.equal(L.overdue, 1000); // the receipt under the brand pays debts under the name too
const M = moneyOf(rel, L);
assert.equal(M.approved, 1500);
assert.equal(M.open, 700);
assert.equal(M.invoiced, 1500);

// stage hint: invoices exist and money is still owed → delivered
assert.equal(suggestStage(client, rel, L), "delivered");
assert.equal(suggestStage({ ...client, stage: "paid" }, rel, L), null);
assert.equal(suggestStage({ ...client, stage: "lost" }, rel, L), null);
assert.equal(suggestStage(client, rel, { ...L, balance: 0 }), "paid");
assert.equal(suggestStage({ name: "x" }, relatedOf({ name: "x" }, data), ledgerOf({ name: "x" }, data)), null);

// tasks
const t1 = newTask({ title: "متابعة", due: "2026-11-30" });
const t2 = newTask({ title: "تسليم", due: "2026-12-01", time: "10:00" });
const t3 = newTask({ title: "قديمة", due: "2026-11-01", done: true });
assert.equal(taskState(t1, "2026-12-01"), "late");
assert.equal(taskState(t2, "2026-12-01"), "today");
assert.equal(taskState(t3, "2026-12-01"), "done");
assert.equal(taskState(newTask({ due: "" }), "2026-12-01"), "later");
const withTasks = { ...client, tasks: [t2, t3, t1] };
assert.deepEqual(allTasks([withTasks], "2026-12-01").map((t) => t.title), ["متابعة", "تسليم", "قديمة"]);
assert.deepEqual(openTasks(withTasks, "2026-12-01"), { n: 2, late: 1, next: "2026-11-30" });

// activity log and stage changes
const u = { name: "هشام" };
let c2 = logActivity(client, "call", "اتصل وطلب عرض", u, "2026-12-01T09:00:00.000Z");
assert.equal(c2.activity[0].by, "هشام");
assert.equal(c2.lastContact, "2026-12-01");
c2 = setStage(c2, "quoted", u);
assert.equal(c2.stage, "quoted");
assert.equal(c2.activity[0].kind, "stage");
assert.equal(setStage(c2, "quoted", u), c2);
let big = client;
for (let i = 0; i < MAX_ACTIVITY + 5; i++) big = logActivity(big, "note", "x" + i, u);
assert.equal(big.activity.length, MAX_ACTIVITY);
assert.equal(big.activity[0].text, "x" + (MAX_ACTIVITY + 4));

// timeline: own entries plus documents, newest first
const tl = timeline(c2, rel);
assert.ok(tl.some((e) => e.kind === "invoice" && e.link === "/invoice/i1"));
assert.ok(tl.some((e) => e.kind === "pay" && e.link === "/entry/r1"));
assert.ok(tl.some((e) => e.kind === "nda" && e.text.includes("وقّع")));
assert.ok(tl.some((e) => e.kind === "quote" && e.text.includes("اعتمد")));
for (let i = 1; i < tl.length; i++) assert.ok(String(tl[i - 1].date) >= String(tl[i].date));

// filters
const c3 = { ...client, phone: "0501112222", tags: ["VIP"], source: "instagram", type: "direct", owner: "هشام", contacts: [{ name: "سارة", phone: "0559998888" }] };
assert.ok(matches(c3, { q: "0559998888" }));
assert.ok(matches(c3, { q: "vip" }));
assert.ok(!matches(c3, { q: "غير موجود" }));
assert.ok(matches(c3, { stage: "lead", source: "instagram", tag: "VIP", owner: "هشام" }));
assert.ok(!matches(c3, { stage: "paid" }));
assert.ok(!matches(c3, { due: true }, { balance: 0 }));
assert.ok(matches(c3, { due: true, late: true }, { balance: 10, lateTasks: 1 }));
assert.deepEqual(parseTags("VIP، رمضان,#مطاعم\nVIP"), ["VIP", "رمضان", "مطاعم"]);

// export → xlsx → import gives the same client back, by Arabic labels
const row = toRow({ ...c3, stage: "approved", sector: "cafe", value: "8000", notes: "ملاحظة" }, LISTS);
assert.equal(row.stage, "معتمد");
assert.equal(row.source, "إنستقرام");
assert.equal(row.type, "عميل مباشر");
assert.equal(row.tags, "VIP");
const sheet = [IO_COLUMNS.map((c) => c.label), IO_COLUMNS.map((c) => row[c.key] ?? "")];
const bytes = xlsxBytes([{ name: "العملاء", rows: sheet }]);
const back = await readXlsx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
assert.deepEqual(back[0], sheet[0]);
const imported = fromRows(back, LISTS);
assert.equal(imported.length, 1);
assert.equal(imported[0].name, "عميل أ");
assert.equal(imported[0].stage, "approved");
assert.equal(imported[0].source, "instagram");
assert.equal(imported[0].type, "direct");
assert.equal(imported[0].sector, "cafe");
assert.equal(imported[0].value, "8000");
assert.deepEqual(imported[0].tags, ["VIP"]);
// rows without a name are skipped; keys work as headers too
assert.equal(fromRows([["name", "phone"], ["", "05"], ["ج", "06"]], LISTS).length, 1);
// merge: existing client keeps its fields and gains tags; new ones start as leads
const merged = mergeImport([{ id: "c1", name: "عميل أ", tags: ["قديم"], tasks: [t1] }], [{ name: "عميل أ", tags: ["VIP"], phone: "05" }, { name: "جديد" }]);
assert.equal(merged[0].isNew, false);
assert.equal(merged[0].client.id, "c1");
assert.deepEqual(merged[0].client.tags, ["قديم", "VIP"]);
assert.equal(merged[0].client.tasks.length, 1);
assert.equal(merged[1].isNew, true);
assert.equal(merged[1].client.stage, "lead");
console.log("crm ok");
