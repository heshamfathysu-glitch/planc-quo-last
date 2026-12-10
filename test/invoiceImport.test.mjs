// Import from an invoice PDF: our own PDFs (embedded data and plain text
// reading), a foreign layout, and Claude's pasted reply. Sample data only.
import fs from "fs";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { buildInvoice } from "../src/pdf/invoice.js";
import { newInvoice, invoiceTotals } from "../src/lib/invoice.js";
import { readKeywords, embedKeywords } from "../src/lib/invoiceEmbed.js";
import { toRows, parseInvoiceRows, parseFullReply, applyImport, reviewRows, convertItems } from "../src/lib/invoiceImport.js";

const ok = (c, m) => { if (!c) throw new Error(m); };
const rd = (p) => new Uint8Array(fs.readFileSync(p));
const assets = { fontRegular: rd("src/assets/fonts/IBMPlexSansArabic-Regular.ttf"), fontBold: rd("src/assets/fonts/IBMPlexSansArabic-Bold.ttf"), logo: rd("src/assets/logo_navy.png") };
const seller = { name: "منشأة تجريبية", cr: "1010000000", vat: "300000000000003", building: "1234", street: "شارع التجربة", district: "حي النموذج", city: "الرياض", postal: "12345", bank: "بنك تجريبي", iban: "SA0000000000000000000000", holder: "منشأة تجريبية" };
const items = [
  { title: "جلسة تصوير تجاري", desc: "تصوير فوتوغرافي للعلامة التجارية ومعالجة الصور", qty: 1, price: 4500 },
  { title: "إنتاج فيديو قصير", desc: "تصوير ومونتاج لكل مقطع", qty: 2, price: 1000 },
];
const buyer = { name: "عميل تجريبي", vat: "311111111111113", cr: "7000000002", building: "4321", street: "طريق الملك", district: "حي العليا", city: "جدة", postal: "23456" };
const std = newInvoice("standard", [], seller, { number: "INV-2026-0041", issueDate: "2026-11-23", issueTime: "10:30:00", supplyDate: "2026-11-22", dueDate: "2026-11-30", subject: "خدمات تصوير وإنتاج فيديو", items, buyer, discount: 500, paid: 2000, notes: "يرجى السداد خلال سبعة أيام." });
const simp = newInvoice("simplified", [], seller, { number: "INV-2026-0042", issueDate: "2026-11-24", issueTime: "09:05:00", supplyDate: "2026-11-24", txn: "جلسة تصوير لفرد", items: [{ title: "جلسة تصوير شخصية", desc: "", qty: 1, price: 690 }] });
const plain = newInvoice("plain", [], seller, { number: "INV-2026-0043", issueDate: "2026-11-25", issueTime: "12:00:00", supplyDate: "2026-11-25", items, buyer: { name: "عميل تجريبي", cr: "7000000002", city: "الدمام" } });

async function open(bytes) {
  const doc = await pdfjsLib.getDocument({ data: bytes, verbosity: 0 }).promise;
  const meta = await doc.getMetadata();
  const its = [];
  for (let n = 1; n <= doc.numPages; n++) for (const it of (await (await doc.getPage(n)).getTextContent()).items) its.push({ ...it, page: n });
  return { keywords: meta.info.Keywords, rows: toRows(its) };
}
const pdf = (inv) => new Uint8Array(buildInvoice(inv, assets).output("arraybuffer"));
const near = (a, b) => Math.abs(a - b) < 0.011;

// 1. embedded data comes back exactly, Arabic included
for (const inv of [std, simp, plain]) {
  const { keywords } = await open(pdf(inv));
  const got = readKeywords(keywords);
  ok(got && got.exact, "embedded " + inv.type);
  for (const k of ["type", "number", "issueDate", "issueTime", "subject", "txn", "discount", "paid", "notes"]) ok(JSON.stringify(got[k]) === JSON.stringify(inv[k]), `${inv.type} ${k}: ${got[k]}`);
  ok(JSON.stringify(got.items) === JSON.stringify(inv.items) && JSON.stringify(got.buyer) === JSON.stringify(inv.buyer), inv.type + " items/buyer");
  ok(!("seller" in got), "seller stays out");
  const filled = applyImport(newInvoice(inv.type, [], seller), got, reviewRows(got, newInvoice(inv.type, [], seller)).map((r) => r.key).concat("number"));
  ok(invoiceTotals(filled).total === invoiceTotals(inv).total, `${inv.type} round trip total ${invoiceTotals(filled).total}`);
}
ok(readKeywords("something else") === null && readKeywords(embedKeywords({ number: "X" })).number === "X", "keywords tag");

// 2. reading the printed text of our own layout (older PDFs have no embedded data)
let r = parseInvoiceRows((await open(pdf(std))).rows);
ok(r.type === "standard" && r.number === "INV-2026-0041", "std head " + JSON.stringify([r.type, r.number]));
ok(r.issueDate === "2026-11-23" && r.issueTime === "10:30:00" && r.supplyDate === "2026-11-22" && r.dueDate === "2026-11-30", "std dates " + JSON.stringify(r));
ok(r.subject === "خدمات تصوير وإنتاج فيديو", "std subject " + r.subject);
ok(r.buyer?.name === "عميل تجريبي" && r.buyer.vat === "311111111111113" && r.buyer.cr === "7000000002", "std buyer " + JSON.stringify(r.buyer));
ok(r.buyer.building === "4321" && r.buyer.city === "جدة" && r.buyer.postal === "23456" && r.buyer.district === "حي العليا" && r.buyer.street === "طريق الملك", "std address " + JSON.stringify(r.buyer));
ok(r.items?.length === 2 && r.items[0].title === "جلسة تصوير تجاري" && r.items[0].qty === 1 && r.items[0].price === 4500 && r.items[1].qty === 2 && r.items[1].price === 1000, "std items " + JSON.stringify(r.items));
ok(r.items[0].desc === "تصوير فوتوغرافي للعلامة التجارية ومعالجة الصور" && r.items[1].desc === "تصوير ومونتاج لكل مقطع", "std desc " + JSON.stringify(r.items));
ok(r.priceBasis === "net" && r.vatRate === 15 && r.discount === 500 && r.paid === 2000 && r.payMethod === "تحويل بنكي", "std money " + JSON.stringify(r));
ok(r.notes === "يرجى السداد خلال سبعة أيام.", "std notes " + r.notes);

r = parseInvoiceRows((await open(pdf(simp))).rows);
ok(r.type === "simplified" && r.number === "INV-2026-0042" && r.txn === "جلسة تصوير لفرد" && r.payMethod === "بطاقة مدى", "simp " + JSON.stringify(r));
ok(r.items?.length === 1 && r.items[0].price === 690 && r.priceBasis === "gross", "simp items " + JSON.stringify(r.items));

r = parseInvoiceRows((await open(pdf(plain))).rows);
ok(r.type === "plain" && r.buyer?.name === "عميل تجريبي" && r.buyer.city === "الدمام" && r.items?.length === 2 && r.items[1].price === 1000, "plain " + JSON.stringify(r));

// a standard invoice read into a simplified one: prices gain VAT, and back
const g = convertItems([{ title: "a", qty: 1, price: 1000, basis: "net" }], "simplified", 15);
ok(g[0].price === 1150 && convertItems([{ ...g[0], basis: "gross" }], "standard", 15)[0].price === 1000, "convert " + JSON.stringify(g));
const intoSimp = applyImport(newInvoice("simplified", [], seller), parseInvoiceRows((await open(pdf(std))).rows), ["items"]);
ok(near(invoiceTotals(intoSimp).total, 7475), "std -> simplified total " + invoiceTotals(intoSimp).total);

// review list: empty editor fields are ticked, filled ones are not
const blank = newInvoice("standard", [], seller);
const rows = reviewRows(r, blank);
ok(rows.find((x) => x.key === "items").empty && !rows.find((x) => x.key === "number").empty && !rows.find((x) => x.key === "type").empty, "review defaults");

// 3. a foreign English layout, one column, label and value on one line
const line = (y, x, s, w = s.length * 5) => ({ str: s, transform: [1, 0, 0, 1, x, y], width: w });
const en = parseInvoiceRows(toRows([
  line(800, 40, "TAX INVOICE"),
  line(770, 40, "Invoice No: A-1029"), line(770, 380, "Date: 05/11/2026"),
  line(740, 40, "Bill To: Sample Buyer LLC"), line(725, 40, "VAT No: 310000000000003"),
  line(680, 40, "Description", 60), line(680, 300, "Qty", 20), line(680, 360, "Unit Price", 50), line(680, 450, "Total", 30),
  line(660, 40, "Logo design", 60), line(660, 300, "2", 6), line(660, 360, "1,200.00", 40), line(660, 450, "2,400.00", 40),
  line(640, 40, "Brand guide", 60), line(640, 300, "1", 6), line(640, 360, "800.00", 30), line(640, 450, "800.00", 30),
  line(610, 300, "Subtotal", 40), line(610, 450, "3,200.00", 40),
  line(595, 300, "VAT 15%", 40), line(595, 450, "480.00", 30),
]));
ok(en.type === "standard" && en.number === "A-1029" && en.issueDate === "2026-11-05" && en.buyer?.name === "Sample Buyer LLC" && en.buyer.vat === "310000000000003", "english head " + JSON.stringify(en));
ok(en.items?.length === 2 && en.items[0].qty === 2 && en.items[0].price === 1200 && en.items[1].price === 800 && en.vatRate === 15, "english items " + JSON.stringify(en.items));

// 4. Claude's reply for a scan
const c = parseFullReply("```json\n" + JSON.stringify({ type: "simplified", number: "INV-٢٠٢٦-٠٠٠٩", issueDate: "24/11/2026", buyer: { name: "أحمد" }, items: [{ title: "جلسة", qty: "2", price: "1,150" }], priceBasis: "gross", paid: 0 }) + "\n```");
ok(c.type === "simplified" && c.number === "INV-2026-0009" && c.issueDate === "2026-11-24" && c.items[0].qty === 2 && c.items[0].price === 1150 && c.buyer.name === "أحمد", "claude " + JSON.stringify(c));
let threw = false;
try { parseFullReply("لا شيء"); } catch { threw = true; }
ok(threw, "bad reply");
console.log("invoiceImport: ok");
