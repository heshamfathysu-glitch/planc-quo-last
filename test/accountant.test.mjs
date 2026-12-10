// «المحاسب الغبي»: the word rules, and whole conversations run against an
// in-memory store. Sample data only: the price list here is made up.
import fs from "fs";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { norm, parseNumber, parseDate, westernDigits, bestMatch, yesNo, intentOf, quantitiesNear } from "../src/lib/chatText.js";
import { accountantFlow } from "../src/data/accountantFlow.js";
import { start, reply, back, rewind } from "../src/lib/accountant.js";
import { loadMemory } from "../src/lib/accountantMemory.js";
import { invoiceTotals, paymentSummary, newInvoice } from "../src/lib/invoice.js";
import { buildQuote } from "../src/pdf/engine.js";
import { embedQuote, readQuoteKeywords } from "../src/lib/quoteEmbed.js";

const ok = (c, m) => { if (!c) throw new Error(m); };

// ---------------------------------------------------------------- words
ok(westernDigits("١٥٠٠") === "1500", "arabic digits");
ok(parseNumber("١,٥٠٠ ريال") === 1500, "number with comma " + parseNumber("١,٥٠٠ ريال"));
ok(parseNumber("2.5 الف") === 2500, "thousands");
ok(parseNumber("بدون") === null, "no number");
const NOW = Date.parse("2026-12-09T06:00:00+03:00");
ok(parseDate("اليوم", NOW) === "2026-12-09", "today");
ok(parseDate("أمس", NOW) === "2026-12-08", "yesterday");
ok(parseDate("بكرة", NOW) === "2026-12-10", "tomorrow");
ok(parseDate("بعد 2 أسبوع", NOW) === "2026-12-23", "after weeks");
ok(parseDate("9/1/2027", NOW) === "2027-01-09", "d/m/y");
ok(parseDate("2026-02-30", NOW) === null, "bad date");
ok(norm("الفاتورةُ") === "الفاتوره", "norm");
ok(yesNo("ايوه") === true && yesNo("لا") === false && yesNo("ربما") === null, "yes/no");
ok(intentOf("ابي فاتوره لهوتلاين") === "invoice" && intentOf("عرض سعر") === "quote", "intent");
ok(bestMatch("تصوير فيديو", [{ label: "تصوير فوتوغرافي" }, { label: "تصوير فيديو" }]).label === "تصوير فيديو", "best match");
ok(quantitiesNear("ابي 3 ريلز و 20 صوره", "ريلز سوشيال") === 3, "qty near");

// ---------------------------------------------------------------- env
function memoryDb(seed = {}) {
  const cols = {};
  for (const [k, v] of Object.entries(seed)) cols[k] = Object.fromEntries(v.map((o) => [o.id, o]));
  let n = 0;
  return {
    cols,
    async list(col) { return Object.values(cols[col] || {}); },
    async get(col, id) { return cols[col]?.[id] || null; },
    async put(col, o) { const id = o.id || `${col}-${++n}`; (cols[col] ||= {})[id] = { ...o, id, updatedAt: new Date(Date.now() + n).toISOString() }; return cols[col][id]; },
    async remove(col, id) { delete cols[col]?.[id]; },
  };
}
const pricing = {
  services: {
    social_reel: { title: "ريلز سوشيال ميديا", desc: "{qty} ريلز بسعر {price} ريال للريل", tiers: [{ min_qty: 1, max_qty: 4, price: 1000 }, { min_qty: 5, max_qty: 99, price: 900 }] },
    social_photo: { title: "تصوير محتوى سوشيال ميديا", desc: "{qty} صورة بسعر {price} ريال للصورة", tiers: [{ min_qty: 1, max_qty: 999, price: 50 }] },
  },
};
const seller = { name: "منشأة تجريبية", vat: "300000000000003" };
async function makeEnv(seed) {
  const db = memoryDb(seed);
  const env = {
    user: { name: "تجربة" }, pricing, seller, theme: null, terms: null, texts: {},
    packages: { packages: [{ id: "pk1", title: "باقة تجريبية", price: 3000, includes: ["5 ريلز", "20 صورة"] }] },
    db, downloads: [], opened: [],
    async refresh(col) { env[col] = await db.list(col); },
    act: {
      open: (p) => env.opened.push(p),
      readFile: async (f) => f.result,
      invoicePdf: async (inv) => env.downloads.push(["invoice", inv.number]),
      collectionPdf: async (inv, i) => env.downloads.push(["collection", inv.number, i]),
      quotePdf: async (q) => env.downloads.push(["quote", q.data.quote_no]),
    },
  };
  for (const c of ["clients", "invoices", "quotes"]) await env.refresh(c);
  env.mem = await loadMemory(db);
  return env;
}
const F = accountantFlow;
const pick = (s, re) => {
  const m = [...s.msgs].reverse().find((x) => x.step === s.step);
  const o = m.options.find((x) => re.test(x.label));
  if (!o) throw new Error(`no option ${re} at ${s.step}: ${m.options.map((x) => x.label).join(" | ")}`);
  return { value: o.value };
};
const at = (s, id) => ok(s.step === id, `expected ${id}, at ${s.step}: ${s.msgs.slice(-3).map((m) => m.text).join(" / ")}`);

// ---------------------------------------------------------------- 1. new invoice with buttons, part paid, two installments
let env = await makeEnv({ clients: [{ id: "c1", name: "شركة الاختبار", vat: "311111111111113", city: "الرياض" }] });
let s = await start(F, env);
at(s, "root");
s = await reply(F, s, pick(s, /فاتورة/), env); at(s, "inv.menu");
s = await reply(F, s, pick(s, /جديدة/), env); at(s, "c.kind");
s = await reply(F, s, pick(s, /سابق/), env); at(s, "c.pick");
s = await reply(F, s, pick(s, /الاختبار/), env); at(s, "inv.type");
s = await reply(F, s, pick(s, /^⭐ فاتورة ضريبية$/), env); at(s, "svc.pick");
s = await reply(F, s, { values: ["p:social_reel"] }, env); at(s, "svc.more");
s = await reply(F, s, pick(s, /لا، كمل/), env); at(s, "svc.qty");
s = await reply(F, s, { text: "3" }, env); at(s, "svc.price");
s = await reply(F, s, pick(s, /سعر القائمة/), env); at(s, "disc");
s = await reply(F, s, { text: "10%" }, env); at(s, "pay.full");
ok(/3,105/.test(s.msgs.at(-1).text), "total with VAT after 10% off: " + s.msgs.at(-1).text);
s = await reply(F, s, pick(s, /دفع جزء/), env); at(s, "pay.paid");
s = await reply(F, s, { text: "1105" }, env); at(s, "pay.plan");
s = await reply(F, s, pick(s, /^2 دفعات/), env); at(s, "pay.every");
s = await reply(F, s, pick(s, /كل شهر/), env); at(s, "pay.due");
s = await reply(F, s, { text: "2026-12-20" }, env); at(s, "pay.method");
s = await reply(F, s, pick(s, /تحويل بنكي/), env); at(s, "d.issue");
s = await reply(F, s, { text: "2026-12-09" }, env); at(s, "d.supply");
s = await reply(F, s, pick(s, /نفس/), env); at(s, "inv.subject"); // due date came from the plan
s = await reply(F, s, pick(s, /📝/), env); at(s, "inv.status");
s = await reply(F, s, pick(s, /مسودة/), env); at(s, "inv.summary");
ok(s.msgs.at(-1).card.rows.some(([k, v]) => k === "الإجمالي" && /3,105/.test(v)), "summary total");
s = await reply(F, s, pick(s, /أنشئ/), env); at(s, "inv.done");
let inv = env.invoices[0];
ok(inv && inv.number === "INV-2026-0001" && inv.type === "standard", "invoice saved " + inv?.number);
ok(inv.items[0].qty === 3 && inv.items[0].price === 1000 && /3 ريلز/.test(inv.items[0].desc), "item " + JSON.stringify(inv.items[0]));
ok(inv.discount === 300 && invoiceTotals(inv).total === 3105, "discount and total " + inv.discount);
ok(inv.buyer.vat === "311111111111113" && inv.issueDate === "2026-12-09" && inv.supplyDate === "2026-12-09", "buyer and dates");
ok(inv.installments.length === 3 && inv.installments[0].paid && inv.installments[0].amount === 1105, "advance installment");
ok(inv.installments[1].amount === 1000 && inv.installments[2].amount === 1000 && inv.installments[2].due === "2027-01-19", "schedule " + JSON.stringify(inv.installments));
ok(paymentSummary(inv).remaining === 2000, "remaining");
ok(env.mem.clients[norm("شركة الاختبار")].prices["p:social_reel"] === 1000, "learned the client's price");
s = await reply(F, s, pick(s, /تنزيل PDF/), env); at(s, "inv.done");
ok(env.downloads.at(-1)[0] === "invoice", "pdf");

// ---------------------------------------------------------------- 2. collection invoice for the next installment, then paid
s = await reply(F, s, pick(s, /تحصيل/), env); at(s, "col.which");
s = await reply(F, s, pick(s, /الدفعة الثانية/), env); at(s, "col.done");
ok(env.downloads.at(-1)[0] === "collection" && env.downloads.at(-1)[2] === 1, "collection pdf " + env.downloads.at(-1));
s = await reply(F, s, pick(s, /دفعها/), env); at(s, "inv.done");
inv = env.invoices[0];
ok(inv.installments[1].paid && paymentSummary(inv).remaining === 1000, "installment paid");

// ---------------------------------------------------------------- 3. one line typed, a word taught once, then understood
s = await reply(F, s, { text: "القائمة" }, env); at(s, "root");
s = await reply(F, s, { text: "فاتورة لشركة الاختبار 5 ريلز" }, env); at(s, "inv.type");
ok(/فاتورة لـ شركة الاختبار/.test(s.msgs.at(-2).text), "understood: " + s.msgs.at(-2).text);
s = await reply(F, s, pick(s, /^⭐/), env); at(s, "svc.more");
s = await reply(F, s, pick(s, /نعم/), env); at(s, "svc.pick");
s = await reply(F, s, { text: "تصوير منيو" }, env); at(s, "svc.teach");
s = await reply(F, s, pick(s, /^تصوير محتوى سوشيال ميديا$/), env); at(s, "svc.more");
ok(env.mem.words[norm("تصوير منيو")] === "p:social_photo", "learned word");
s = await reply(F, s, pick(s, /لا، كمل/), env); at(s, "svc.price"); // 5 reels: qty known
ok(s.msgs.at(-1).options.some((o) => /سعر القائمة: 900/.test(o.label)) && s.msgs.at(-1).options.some((o) => /آخر سعر لهذا العميل: 1,000/.test(o.label)), "price choices");
s = await reply(F, s, pick(s, /آخر سعر/), env); at(s, "svc.qty");
s = await reply(F, s, { text: "٢٠" }, env); at(s, "svc.price");
s = await reply(F, s, pick(s, /مبلغ مخصص/), env); at(s, "svc.custom");
s = await reply(F, s, { text: "45" }, env); at(s, "disc");
// a wrong answer, then back one step
s = await reply(F, s, { text: "كلام" }, env); at(s, "disc");
s = await back(F, s, env); at(s, "svc.custom");
s = await reply(F, s, { text: "40" }, env); at(s, "disc");
ok(s.ctx.svcs[1].price === 40, "back then new price");
s = await reply(F, s, pick(s, /لا يوجد/), env); at(s, "pay.full");
s = await reply(F, s, pick(s, /نعم، دفع كامل/), env); at(s, "pay.method");
ok(/⭐ تحويل بنكي/.test(s.msgs.at(-1).options[0].label), "remembered pay method");
s = await reply(F, s, pick(s, /تحويل/), env); at(s, "d.issue");
s = await reply(F, s, pick(s, /اليوم/), env); at(s, "d.supply");
s = await reply(F, s, pick(s, /نفس/), env); at(s, "inv.subject"); // paid in full: no due date
s = await reply(F, s, { text: "محتوى ديسمبر" }, env); at(s, "inv.status");
s = await reply(F, s, pick(s, /مدفوعة/), env); at(s, "inv.summary");
// fix one part from the summary and come back to it
s = await reply(F, s, pick(s, /عدّل/), env); at(s, "inv.fix");
s = await reply(F, s, pick(s, /الخصم/), env); at(s, "disc");
s = await reply(F, s, { text: "500" }, env); at(s, "inv.summary");
s = await reply(F, s, pick(s, /أنشئ/), env); at(s, "inv.done");
inv = env.invoices.find((i) => i.number === "INV-2026-0002");
ok(inv && inv.items.length === 2 && inv.items[0].price === 1000 && inv.items[1].qty === 20 && inv.items[1].price === 40, "typed invoice " + JSON.stringify(inv?.items));
ok(inv.discount === 500 && inv.subject === "محتوى ديسمبر" && inv.status === "paid" && paymentSummary(inv).full, "typed invoice paid");
// rewind: change an earlier answer
const reelMsg = s.msgs.find((m) => m.from === "me" && m.text === "45");
ok(!reelMsg, "the undone answer is gone");

// ---------------------------------------------------------------- 4. change status
s = await reply(F, s, { text: "القائمة" }, env);
s = await reply(F, s, pick(s, /فاتورة/), env);
s = await reply(F, s, pick(s, /تغيير حالة/), env); at(s, "st.pick");
s = await reply(F, s, { text: "0001" }, env); at(s, "st.set");
s = await reply(F, s, pick(s, /مدفوعة/), env); at(s, "st.paid");
s = await reply(F, s, pick(s, /كامل المبلغ/), env); at(s, "inv.done");
inv = env.invoices.find((i) => i.number === "INV-2026-0001");
ok(inv.status === "paid" && paymentSummary(inv).full, "status paid");

// ---------------------------------------------------------------- 5. new quote for a new client, then to invoice
s = await reply(F, s, { text: "القائمة" }, env);
s = await reply(F, s, pick(s, /عرض سعر/), env); at(s, "q.menu");
s = await reply(F, s, pick(s, /عرض جديد/), env); at(s, "c.kind");
s = await reply(F, s, pick(s, /عميل جديد/), env); at(s, "c.name");
s = await reply(F, s, { text: "مقهى التجربة" }, env); at(s, "q.ctype");
s = await reply(F, s, pick(s, /عميل مباشر/), env); at(s, "svc.pick");
ok(env.clients.some((c) => c.name === "مقهى التجربة"), "new client saved");
s = await reply(F, s, { values: ["p:social_photo", "k:pk1"] }, env); at(s, "svc.more");
s = await reply(F, s, pick(s, /لا، كمل/), env); at(s, "svc.qty");
s = await reply(F, s, pick(s, /^10$/), env); at(s, "svc.price");
s = await reply(F, s, pick(s, /سعر القائمة/), env); at(s, "svc.price"); // the package: no quantity
s = await reply(F, s, pick(s, /سعر القائمة/), env); at(s, "disc");
s = await reply(F, s, pick(s, /لا يوجد/), env); at(s, "q.valid");
s = await reply(F, s, pick(s, /14/), env); at(s, "q.summary");
s = await reply(F, s, pick(s, /أنشئ العرض/), env); at(s, "q.done");
let q = env.quotes[0];
const card = q.data.pages[0].blocks.find((b) => b.type === "card");
ok(q.data.client === "مقهى التجربة" && card.items[0].service === "social_photo" && card.items[0].qty === 10 && !("unit_price" in card.items[0]), "quote card " + JSON.stringify(card.items));
ok(card.items[1].title === "باقة تجريبية" && card.items[1].amount === 3000, "package line");
ok(q.total === 4025 && /صالح حتى/.test(JSON.stringify(q.data)), "quote total " + q.total);
s = await reply(F, s, pick(s, /حوله لفاتورة/), env); at(s, "inv.type");
s = await reply(F, s, pick(s, /مبسطة/), env); at(s, "pay.full");
s = await reply(F, s, pick(s, /لم يدفع/), env); at(s, "pay.plan");
s = await reply(F, s, pick(s, /دفعة واحدة/), env); at(s, "pay.due");
s = await reply(F, s, pick(s, /بعد 7/), env); at(s, "pay.method");
s = await reply(F, s, pick(s, /مدى/), env); at(s, "d.issue");
s = await reply(F, s, pick(s, /اليوم/), env);
s = await reply(F, s, pick(s, /نفس/), env); at(s, "inv.subject");
s = await reply(F, s, pick(s, /بدون/), env);
s = await reply(F, s, pick(s, /مسودة/), env); at(s, "inv.summary");
s = await reply(F, s, pick(s, /احفظ التعديلات/), env); at(s, "inv.done");
inv = env.invoices.find((i) => i.quoteId === q.id);
ok(inv && inv.type === "simplified" && invoiceTotals(inv).total === 4025 && inv.items[0].price === 575, "converted invoice " + JSON.stringify(inv?.items) + invoiceTotals(inv || {}).total);

// ---------------------------------------------------------------- 6. edit a quote's price; rewind an answer
s = await reply(F, s, { text: "القائمة" }, env);
s = await reply(F, s, pick(s, /عرض سعر/), env);
s = await reply(F, s, pick(s, /تعديل عرض/), env); at(s, "q.pickEdit");
s = await reply(F, s, pick(s, /مقهى/), env); at(s, "q.fix");
s = await reply(F, s, pick(s, /الخدمات/), env); at(s, "svc.manage");
s = await reply(F, s, pick(s, /سعر باقة/), env); at(s, "svc.price");
s = await reply(F, s, { text: "2500" }, env); at(s, "svc.manage");
const myAnswer = s.msgs.filter((m) => m.from === "me").at(-1);
s = await rewind(F, s, myAnswer.id, env); at(s, "svc.price");
s = await reply(F, s, { text: "2800" }, env); at(s, "svc.manage");
s = await reply(F, s, pick(s, /✅ تم/), env); at(s, "q.summary");
s = await reply(F, s, pick(s, /احفظ التعديلات/), env); at(s, "q.done");
q = env.quotes.find((x) => x.id === q.id);
ok(q.data.pages[0].blocks.find((b) => b.type === "card").items[1].amount === 2800, "quote edited");

// ---------------------------------------------------------------- 7. a file: our quote PDF read back
const data = q.data;
const { doc } = buildQuote(data, {
  fontRegular: new Uint8Array(fs.readFileSync("src/assets/fonts/IBMPlexSansArabic-Regular.ttf")),
  fontBold: new Uint8Array(fs.readFileSync("src/assets/fonts/IBMPlexSansArabic-Bold.ttf")),
  logo: new Uint8Array(fs.readFileSync("src/assets/logo_navy.png")),
}, pricing, null);
doc.setDocumentProperties({ keywords: embedQuote(data) });
const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(doc.output("arraybuffer")) }).promise;
const meta = await pdf.getMetadata();
const back2 = readQuoteKeywords(meta.info.Keywords);
ok(back2 && back2.quote_no === data.quote_no && back2.client === "مقهى التجربة", "quote read back from the PDF");
s = await reply(F, s, { text: "القائمة" }, env);
s = await reply(F, s, pick(s, /أرفق ملف/), env); at(s, "file.ask");
s = await reply(F, s, { file: { name: "q.pdf", result: { kind: "quote", data: back2 } } }, env); at(s, "fq.show");
ok(/موجود في سجل العروض/.test(s.msgs.at(-1).text), "known quote");

// ---------------------------------------------------------------- 8. an invoice file: learn the client and prices
s = await reply(F, s, { text: "القائمة" }, env);
s = await reply(F, s, pick(s, /أرفق ملف/), env);
const found = { type: "standard", number: "X-9", buyer: { name: "عميل من ملف", vat: "322222222222223" }, items: [{ title: "مونتاج فيديو", qty: 2, price: 600, basis: "net" }], priceBasis: "net", vatRate: 15 };
s = await reply(F, s, { file: { name: "inv.pdf", result: { kind: "invoice", found } } }, env); at(s, "learn.show");
s = await reply(F, s, pick(s, /احفظ العميل/), env); at(s, "learn.show");
s = await reply(F, s, pick(s, /احفظ الخدمات/), env); at(s, "learn.show");
ok(env.clients.some((c) => c.name === "عميل من ملف" && c.vat === "322222222222223"), "client from file");
const learned = env.mem.services.find((x) => x.label === "مونتاج فيديو");
ok(learned && env.mem.clients[norm("عميل من ملف")].prices[learned.key] === 600, "prices from file");
s = await reply(F, s, { file: { name: "scan.jpg", result: { kind: "image" } } }, env);
ok(s.step === "learn.show", "a file outside a file step is refused politely");

// ---------------------------------------------------------------- 9. memory screen corrects a price
s = await reply(F, s, pick(s, /انتهينا/), env); at(s, "root");
s = await reply(F, s, pick(s, /ما تعلمته/), env); at(s, "mem.show");
s = await reply(F, s, pick(s, /أسعار العملاء/), env);
s = await reply(F, s, pick(s, /شركة الاختبار/), env); at(s, "mem.client");
s = await reply(F, s, pick(s, /ريلز/), env); at(s, "mem.price");
s = await reply(F, s, { text: "950" }, env); at(s, "mem.client");
ok((await loadMemory(env.db)).clients[norm("شركة الاختبار")].prices["p:social_reel"] === 950, "corrected price stored");

// ---------------------------------------------------------------- 10. the admin's text replaces a message
env.texts = { root: "أهلا {x}" };
const s2 = await start(F, env);
ok(s2.msgs[0].text === "أهلا ", "text override");
ok(newInvoice, "imports");

console.log("accountant ok");
