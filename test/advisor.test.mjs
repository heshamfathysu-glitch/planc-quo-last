import { buildCourtPrompt, caseFile, caseClients, buildPrompt } from "../src/lib/advisor.js";
const ok = (c, m) => { if (!c) throw new Error(m); };

// made-up client with one quote, one part-paid invoice and one NDA
const data = {
  clients: [{ name: "شركة المثال", cr: "7000000001", city: "جدة" }],
  quotes: [{ status: "approved", total: 10000, data: { client: "شركة المثال", quote_no: "Q-1", issue_date: "2026-11-01", pages: [{ blocks: [
    { type: "card", items: [{ title: "8 ريلز", amount: 10000 }] },
    { type: "terms", items: [{ title: "التعديلات", text: "جولتا تعديل فقط" }] },
  ] }] } }, { data: { client: "عميل آخر" } }],
  invoices: [{ type: "standard", status: "issued", number: "INV-1", buyer: { name: "شركة المثال" }, items: [{ title: "8 ريلز", qty: 1, price: 10000 }], vatRate: 15, installments: [{ label: "الأولى", amount: 5750, paid: true }, { label: "الثانية", amount: 5750, paid: false }] }],
  ndas: [{ number: "NDA-1", client: { name: "شركة المثال" }, years: 2, sign: { planc: { img: "x" }, client: {} } }],
};
const file = caseFile("شركة المثال", data);
ok(file.includes("Q-1") && file.includes("جولتا تعديل فقط") && file.includes("8 ريلز = 10,000.00"), "quote with terms");
ok(file.includes("INV-1") && file.includes("المتبقي 5,750.00") && file.includes("غير مدفوعة"), "invoice with payments");
ok(file.includes("NDA-1") && file.includes("من العميل: لا"), "nda");
ok(!file.includes("عميل آخر"), "other clients left out");
ok(JSON.stringify(caseClients(data)) === JSON.stringify(["شركة المثال", "عميل آخر"].sort((a, b) => a.localeCompare(b, "ar"))), "client list");

const p = buildCourtPrompt({ client: "شركة المثال", dispute: "العميل يرفض سداد الدفعة الثانية", claim: "سداد 5,750", mode: "full", data, seller: { name: "PLAN C" } });
ok(p.includes("محامي العميل") && p.includes("محامي PLAN C") && p.includes("القاضي") && p.includes("سداد 5,750") && p.includes("INV-1") && p.includes("لا تغني عن محام مرخص"), "full hearing prompt");
const j = buildCourtPrompt({ client: "", dispute: "وقائع", mode: "judge", data });
ok(j.includes("قاض سعودي") && !j.includes("ملف العميل") && !j.includes("ما يطلبه"), "judge only, no client");
ok(buildPrompt({ role: "auditor", question: "س", picks: ["invoices"], data: { invoices: [] } }).endsWith("س"), "advisor prompt without data");
console.log("advisor: ok");
