// الحسابات: balances, statements, aging, register, VAT, the xlsx writer and
// the report PDF. Made-up names and amounts only.
import fs from "fs";
import { newInvoice } from "../src/lib/invoice.js";
import {
  newEntry, nextEntryNumber, partyLines, statement, aging, balances, totals, registerRows, vatSummary, expensesByCategory,
  billSummary, vatInside, waPhone, waLink, mailLink, statementMessage,
} from "../src/lib/accounts.js";
import { statementReport, balancesReport, registerReport, vatSheet } from "../src/lib/accountReports.js";
import { xlsxBytes } from "../src/lib/xlsx.js";
import { buildReport } from "../src/pdf/report.js";

const ok = (c, m) => { if (!c) throw new Error(m); };
const rd = (p) => new Uint8Array(fs.readFileSync(p));
const assets = { fontRegular: rd("src/assets/fonts/IBMPlexSansArabic-Regular.ttf"), fontBold: rd("src/assets/fonts/IBMPlexSansArabic-Bold.ttf"), logo: rd("src/assets/logo_navy.png") };
const seller = { name: "منشأة تجريبية", vat: "300000000000003" };

// two sales invoices to one client (one with installments), one draft
const inv1 = { ...newInvoice("standard", [], seller, { number: "INV-2026-0001", issueDate: "2026-09-01", dueDate: "2026-09-08", items: [{ title: "تصوير", qty: 1, price: 1000 }], buyer: { name: "عميل  أ" } }), id: "i1", status: "issued", paid: 300, paidDate: "2026-09-05" };
const inv2 = { ...newInvoice("plain", [], seller, { number: "INV-2026-0002", issueDate: "2026-11-01", dueDate: "2026-11-30", items: [{ title: "فيديو", qty: 2, price: 500 }], buyer: { name: "عميل أ" } }), id: "i2", status: "issued",
  installments: [{ id: "a", label: "الأولى", amount: 400, paid: true, paidDate: "2026-11-02" }, { id: "b", label: "الثانية", amount: 600, paid: false }] };
const draft = { ...newInvoice("plain", [], seller, { number: "INV-2026-0003", issueDate: "2026-11-05", items: [{ title: "x", qty: 1, price: 999 }], buyer: { name: "عميل أ" } }), id: "i3", status: "draft" };
const invoices = [inv1, inv2, draft];

// entries: an opening balance, a receipt, a bill part paid, a payment
const e = (kind, x) => ({ ...newEntry(kind, [], x), id: kind + x.date });
const entries = [
  e("opening", { date: "2026-01-01", partyType: "client", partyName: "عميل أ", amount: 200 }),
  e("receipt", { date: "2026-11-10", partyType: "client", partyName: "عميل أ", amount: 100 }),
  e("bill", { date: "2026-10-01", dueDate: "2026-10-15", partyType: "supplier", partyName: "مورد ب", amount: 1150, vat: 150, paid: 500, paidDate: "2026-10-02", category: "تصوير ومصورون" }),
  e("payment", { date: "2026-11-01", partyType: "supplier", partyName: "مورد ب", amount: 250 }),
  e("bill", { date: "2026-11-20", partyType: "supplier", partyName: "مورد ج", amount: 300, vat: 0, category: "برامج واشتراكات" }),
];
const data = { invoices, entries };

// numbering
ok(nextEntryNumber([{ number: "BILL-2026-0007" }, { number: "RV-2026-0009" }], "bill", "2026") === "BILL-2026-0008", "bill number");
ok(newEntry("receipt", [], {}).number.startsWith("RV-"), "receipt prefix");
ok(vatInside(1150) === 150, "vat inside " + vatInside(1150));
ok(billSummary(entries[2]).remaining === 650, "bill remaining");

// client: 200 opening + 1150 (inv1 with VAT) + 1000 (inv2) - 300 - 400 - 100 = 1550
const lines = partyLines("client", "عميل أ", data);
ok(!lines.some((l) => l.ref === "INV-2026-0003"), "draft invoice left out");
let st = statement("client", "عميل أ", data);
ok(st.closing === 1550, "client closing " + st.closing);
ok(st.debit === 2350 && st.credit === 800, `client debit/credit ${st.debit}/${st.credit}`);
// period: before 2026-11-01 everything is brought forward
st = statement("client", "عميل أ", data, "2026-11-01", "2026-11-30");
ok(st.opening === 1050 && st.closing === 1550 && st.rows.length === 3, `period ${st.opening} ${st.closing} ${st.rows.length}`);
ok(st.rows[0].debit === 1000, "same day: invoice before payment");

// aging (FIFO): payments 800 clear opening 200 and 600 of inv1 -> inv1 550 left (late), inv2 1000 not due yet
let a = aging("client", "عميل أ", data, "2026-11-20");
ok(a.current === 1000 && a.overdue === 550 && a.oldest === "2026-09-08", "client aging " + JSON.stringify(a));
ok(a.d90 === 550, "inv1 is 61-90 days late");

// supplier: 1150 bill - 500 paid on bill - 250 payment = 400 owed
st = statement("supplier", "مورد ب", data);
ok(st.closing === 400, "supplier closing " + st.closing);
a = aging("supplier", "مورد ب", data, "2026-11-20");
ok(a.d60 === 400, "supplier aging " + JSON.stringify(a));

const T = totals(data, "2026-11-20");
ok(T.receivable === 1550 && T.payable === 700 && T.net === 850, "totals " + JSON.stringify(T));
ok(balances("supplier", data).map((r) => r.name).join() === "مورد ب,مورد ج", "creditors sorted by balance");

// register: 2 live invoices + 5 entries
const reg = registerRows(data);
ok(reg.length === 7 && reg[0].date === "2026-11-20", "register " + reg.length);
ok(reg.find((r) => r.number === "INV-2026-0002").remaining === 600, "invoice remaining in register");

// VAT guide: sales 1000+1000 taxable, VAT 150 (plain has none); purchases 1000+300, VAT 150
const v = vatSummary(data, "2026-01-01", "2026-12-31");
ok(v.salesVat === 150 && v.buysVat === 150 && v.net === 0 && v.buys === 1300, "vat " + JSON.stringify(v));
ok(expensesByCategory(entries)[0].category === "تصوير ومصورون", "expenses by category");

// sending
ok(waPhone("055 123 4567") === "966551234567" && waPhone("+966 55 123 4567") === "966551234567" && waPhone("") === "", "wa phone");
ok(waLink("0551234567", "مرحبا").startsWith("https://wa.me/966551234567?text=%D9"), "wa link");
ok(mailLink("a@b.co", "س", "ن").startsWith("mailto:a@b.co?subject="), "mail link");
ok(statementMessage("client", "عميل أ", { closing: 1550 }).includes("1,550.00"), "message");

// reports: PDF builds, long lists run over pages; xlsx opens in openpyxl
const sr = statementReport("client", "عميل أ", statement("client", "عميل أ", data, "2026-11-01", ""), "2026-11-01", "");
const many = { ...sr.pdf, rows: Array.from({ length: 60 }, (_, i) => ["2026-11-01", `REF-${i}`, "حركة تجريبية طويلة الوصف", i * 10, null, i * 10]) };
for (const [name, spec, pages] of [
  ["statement", sr.pdf, 1], ["long", many, 3],
  ["debtors", balancesReport("client", balances("client", data)).pdf, 1],
  ["register", registerReport(reg, "", "").pdf, 1],
  ["empty", { ...sr.pdf, rows: [] }, 1],
]) {
  const doc = buildReport(spec, assets);
  ok(doc.getNumberOfPages() === pages, `${name}: ${doc.getNumberOfPages()} pages`);
  if (process.env.REPORT_OUT) fs.writeFileSync(`${process.env.REPORT_OUT}/${name}.pdf`, Buffer.from(doc.output("arraybuffer")));
}
const book = xlsxBytes([sr.sheet, balancesReport("supplier", balances("supplier", data)).sheet, registerReport(reg, "", "").sheet, vatSheet(v, expensesByCategory(entries), "", "")]);
ok(book[0] === 0x50 && book[1] === 0x4b, "zip signature");
const out = process.env.REPORT_OUT || "/tmp";
fs.writeFileSync(`${out}/accounts.xlsx`, book);
console.log("accounts ok");
