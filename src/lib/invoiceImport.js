// "استيراد من فاتورة PDF": reads a whole invoice (dates, buyer, services,
// discount, payment) so the invoice editor can fill its fields from it.
// Three routes, best first:
//   1. invoices exported by this app carry their own data inside the PDF
//      (document keywords), so they come back exactly as they were saved;
//   2. any other text PDF is read in the browser from the positions of its
//      words: labels, the two party columns and the services table;
//   3. an image, a scan or an odd layout goes to Claude on the user's own
//      subscription (INVOICE_FULL_PROMPT), and the reply is pasted back.
// Nothing here changes how an invoice PDF looks.
import { norm, clean, partyFields, BUYER_HEAD, SELLER_HEAD, TABLE_HEAD, INVOICE_FIELDS } from "./docExtract.js";
import { PAY_METHODS, VAT_RATE } from "./invoice.js";
import { readKeywords } from "./invoiceEmbed.js";

// ---------- 2. text PDFs, from word positions ----------
const NUM = /^[(-]?\s*(SAR|ر\.?س\.?)?\s*[\d٠-٩][\d٠-٩,٬.]*\s*(SAR|ر\.?س\.?|ريال)?\s*\)?$/i;
const PCT = /^%?\s*\d{1,2}(\.\d+)?\s*%?$/;
const num = (s) => {
  const v = parseFloat(norm(s).replace(/[,٬\s]|SAR|ر\.?س\.?|ريال/gi, "").replace(/[()]/g, ""));
  return Number.isFinite(v) ? v : null;
};
const isNum = (s) => NUM.test(s.trim()) && !/^\d{4}-\d{2}-\d{2}$/.test(s.trim());
const DATE_RE = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/;
const isoDate = (s) => {
  const m = norm(s).match(DATE_RE);
  if (!m) return "";
  const [y, mo, d] = m[1] ? [m[1], m[2], m[3]] : [m[6], m[5], m[4]];
  if (+mo > 12 || +d > 31) return "";
  return `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
};
const TIME_RE = /\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/;

// pdf.js items -> rows, top to bottom; each part keeps its position
export function toRows(items) {
  const rows = [];
  for (const it of items) {
    const s = clean(norm(it.str ?? it.s ?? ""));
    if (!s) continue;
    const x = it.transform ? it.transform[4] : it.x;
    const y = Math.round(it.transform ? it.transform[5] : it.y);
    const w = it.width ?? it.w ?? 0;
    let row = rows.find((r) => r.page === (it.page || 1) && Math.abs(r.y - y) <= 3);
    if (!row) rows.push((row = { page: it.page || 1, y, parts: [] }));
    row.parts.push({ x, w, cx: x + w / 2, s });
  }
  rows.sort((a, b) => a.page - b.page || b.y - a.y);
  for (const r of rows) {
    r.parts.sort((a, b) => a.x - b.x);
    const text = r.parts.map((p) => p.s).join("");
    const arabic = (text.match(/[؀-ۿ]/g) || []).length > text.length / 3;
    r.text = (arabic ? [...r.parts].reverse() : r.parts).map((p) => p.s).join(" ");
  }
  return rows;
}

// the value for a label: on the same row next to it, or in the row just
// under it (header rows: labels above, values below), nearest in x
function near(rows, labelRe, valueTest, { from = 0, to = rows.length } = {}) {
  for (let i = from; i < to; i++) {
    for (const lab of rows[i].parts) {
      if (!labelRe.test(lab.s)) continue;
      // same part: "Invoice No: INV-1"
      const rest = lab.s.replace(labelRe, "").replace(/^[\s:：.\-/#]+/, "").trim();
      if (rest && valueTest(rest)) return rest;
      const same = rows[i].parts.filter((p) => p !== lab && valueTest(p.s) && Math.abs(p.cx - lab.cx) < 260)
        .sort((a, b) => Math.abs(a.cx - lab.cx) - Math.abs(b.cx - lab.cx));
      if (same[0]) return same[0].s;
      const below = rows[i + 1];
      if (below && below.page === rows[i].page && rows[i].y - below.y < 32) {
        const c = below.parts.filter((p) => valueTest(p.s)).sort((a, b) => Math.abs(a.cx - lab.cx) - Math.abs(b.cx - lab.cx))[0];
        if (c && Math.abs(c.cx - lab.cx) < 120) return c.s;
      }
    }
  }
  return "";
}

const LABELS = {
  number: /رقم\s*الفاتورة|Invoice\s*(No\.?|Number|#)/i,
  issueDate: /تاريخ\s*(الإصدار|الاصدار|الفاتورة|الطلب)|(Issue|Invoice)\s*Date|^Date$/i,
  issueTime: /وقت\s*(الإصدار|الاصدار)|(Issue\s*)?Time/i,
  supplyDate: /تاريخ\s*التوريد|Supply\s*Date|Delivery\s*Date/i,
  dueDate: /تاريخ\s*الاستحقاق|Due\s*Date/i,
  discount: /^(الخصم|خصم|Discount)/i,
  paid: /^(المدفوع|المبلغ\s*المدفوع|Paid|Amount\s*Paid)$/i,
  payMethod: /طريقة\s*(السداد|الدفع)|^الطريقة$|Payment\s*Method/i,
};
const TOTALS = /المبلغ\s*الخاضع|إجمالي\s*الخدمات|الإجمالي\s*قبل|المجموع|^الإجمالي\s*شامل|Sub\s*-?total|Taxable\s*Amount|Total\s*(excl|before|incl)|^Total$/i;

function partyLines(rows, from, to) {
  // two columns side by side: split at the middle between the headings
  const heads = [];
  for (let i = from; i < to; i++) for (const p of rows[i].parts) {
    if (BUYER_HEAD.test(p.s) && !SELLER_HEAD.test(p.s)) heads.push({ side: "buyer", p, i });
    else if (SELLER_HEAD.test(p.s) && !BUYER_HEAD.test(p.s)) heads.push({ side: "seller", p, i });
    else if (/بيانات\s*العملية/.test(p.s)) heads.push({ side: "txn", p, i });
  }
  const out = { buyer: [], seller: [], txn: [] };
  const b = heads.find((h) => h.side !== "seller"), s = heads.find((h) => h.side === "seller");
  if (b && s && Math.abs(b.p.cx - s.p.cx) > 120) {
    const mid = (b.p.cx + s.p.cx) / 2;
    const bLeft = b.p.cx < mid;
    const start = Math.min(b.i, s.i);
    const lines = { left: [], right: [] };
    for (let i = start; i < to; i++) {
      for (const side of ["left", "right"]) {
        const parts = rows[i].parts.filter((p) => (side === "left" ? p.cx < mid : p.cx >= mid));
        if (!parts.length) continue;
        const text = parts.map((p) => p.s).join("");
        const arabic = (text.match(/[؀-ۿ]/g) || []).length > text.length / 3;
        lines[side].push((arabic ? [...parts].reverse() : parts).map((p) => p.s).join(" "));
      }
    }
    out[b.side] = bLeft ? lines.left : lines.right;
    out.seller = bLeft ? lines.right : lines.left;
    return out;
  }
  // one column: from the buyer heading to the next heading
  if (b) {
    const next = heads.find((h) => h.i > b.i && h.side === "seller");
    out[b.side] = rows.slice(b.i, next ? next.i : to).map((r) => r.text);
  }
  return out;
}

// "1234، شارع التجربة، حي النموذج" / "الرياض، 12345، المملكة العربية السعودية":
// the first line is building, street, district; the next one city, postal
function plainAddress(lines) {
  const k = lines.findIndex((l) => /العنوان\s*الوطني|^Address/i.test(l));
  if (k < 0) return {};
  const parts = (l) => l.replace(/العنوان\s*الوطني|Address\s*:?/gi, "").split(/[،,]/).map((x) => x.trim())
    .filter((x) => x && !/المملكة\s*العربية\s*السعودية|Saudi\s*Arabia/i.test(x));
  const raw = lines.slice(k, k + 3).filter((l) => !/الرقم\s*الضريبي|السجل|VAT|C\.?R\.?/i.test(l));
  const ls = raw.map((l) => ({ p: parts(l), city: /المملكة|Saudi/i.test(l) })).filter((x) => x.p.length);
  const o = {};
  ls.forEach(({ p, city }, li) => {
    const last = city || (li === ls.length - 1 && ls.length > 1);
    for (const x of p) {
      if (/^\d{4}$/.test(x) && !o.building) o.building = x;
      else if (/^\d{5}$/.test(x) && !o.postal) o.postal = x;
      else if (/^حي\s|District|Dist\.?$/i.test(x) && !o.district) o.district = x;
      else if (/\d{6,}/.test(x) || !/\p{L}{2}/u.test(x)) continue;
      else if (/^(شارع|طريق)\s|Street|Road|St\.?$/i.test(x) && !o.street) o.street = x;
      else if ((last || p.some((y) => /^\d{5}$/.test(y))) && !o.city) o.city = x;
      else if (!last && !o.street) o.street = x;
      else if (!o.city) o.city = x;
    }
  });
  return o;
}

const COLS = [
  ["qty", /الكمية|العدد|Qty|Quantity/i],
  ["price", /سعر\s*الوحدة|Unit\s*Price|^Price|^Rate$/i],
  ["net", /الصافي|Net\s*Amount|Taxable/i],
  ["vatAmt", /^مبلغ$|مبلغ\s*الضريبة|VAT\s*Amount|Tax\s*Amount/i],
  ["rate", /^نسبة$|نسبة\s*الضريبة|VAT\s*%|Tax\s*Rate/i],
  ["total", /الإجمالي|المجموع|^Total|^Amount$|Line\s*Total/i],
  ["desc", /وصف|الوصف|البيان|الخدمة|Description|Item|Service/i],
];

function readTable(rows, head, docType) {
  // header: the head row and the label rows just under it (two-line labels)
  let end = head + 1;
  while (end < rows.length && end < head + 4 && !rows[end].parts.some((p) => isNum(p.s)) && rows[head].y - rows[end].y < 30) end++;
  const hp = rows.slice(head, end).flatMap((r) => r.parts);
  // merge labels stacked in one column
  const cols = [];
  for (const p of hp) {
    const c = cols.find((x) => Math.abs(x.cx - p.cx) < 22);
    if (c) c.text += " " + p.s;
    else cols.push({ cx: p.cx, text: p.s });
  }
  const at = {};
  for (const [k, re] of COLS) {
    const c = cols.filter((x) => re.test(x.text) && !Object.values(at).includes(x));
    if (c.length) at[k] = k === "total" ? c.sort((a, b) => Math.abs(b.cx - 297) - Math.abs(a.cx - 297))[0] : c[0];
  }
  const priceText = at.price?.text || "";
  const priceBasis = /شامل|incl/i.test(priceText) ? "gross" : /قبل|excl|before/i.test(priceText) ? "net" : docType === "simplified" ? "gross" : "net";
  const totalGross = !at.total || /شامل|incl/i.test(at.total.text) || docType === "simplified" || docType === "plain";

  const items = [];
  let last = end;
  // the title block repeats at the top of every page
  const repeat = new Set(rows.filter((r) => r.page === rows[head].page).slice(0, 3).map((r) => r.text));
  for (let i = end; i < rows.length; i++) {
    const r = rows[i];
    if (TOTALS.test(r.text) || (r.page > rows[head].page && TABLE_HEAD.test(r.text))) { if (TOTALS.test(r.text)) { last = i; break; } continue; }
    if (r.page !== rows[head].page && repeat.has(r.text)) continue;
    if (/PLAN C \/|\|\s*\d+\s*\/\s*\d+$|صفحة\s*\d+/.test(r.text)) continue;
    last = i + 1;
    const nums = r.parts.filter((p) => isNum(p.s) || PCT.test(p.s));
    const words = r.parts.filter((p) => !nums.includes(p));
    const pick = (k) => {
      if (!at[k]) return null;
      const c = nums.filter((p) => Math.abs(p.cx - at[k].cx) < 45).sort((a, b) => Math.abs(a.cx - at[k].cx) - Math.abs(b.cx - at[k].cx))[0];
      return c ? num(c.s) : null;
    };
    const text = (() => {
      const t = words.map((p) => p.s).join("");
      const ar = (t.match(/[؀-ۿ]/g) || []).length > t.length / 3;
      return (ar ? [...words].reverse() : words).map((p) => p.s).join(" ");
    })();
    if (nums.length) {
      const qty = pick("qty");
      let price = pick("price");
      const total = pick("total");
      const net = pick("net");
      let basis = priceBasis;
      const q = qty || 1;
      if (price == null && net != null) { price = net / q; basis = "net"; }
      if (price == null && total != null) { price = total / q; basis = totalGross ? "gross" : "net"; }
      if (price == null && nums.length) { price = num(nums[nums.length - 1].s) / q; }
      items.push({ title: text, desc: "", qty: q, price: Math.round((price || 0) * 100) / 100, basis });
    } else if (items.length && text) {
      const it = items[items.length - 1];
      it.desc = it.desc ? `${it.desc} ${text}` : text;
    }
  }
  return { items, last, priceBasis };
}

export function parseInvoiceRows(rows) {
  const all = rows.map((r) => r.text).join("\n");
  const top = rows.slice(0, 4).map((r) => r.text).join(" ");
  const type = /مبسطة|Simplified/i.test(top) ? "simplified"
    : /ضريبية|Tax\s*Invoice|VAT\s*Invoice/i.test(top) || /3\d{13}3/.test(all.replace(/\s/g, "")) ? "standard" : "plain";
  const out = { type };

  const n = near(rows, LABELS.number, (s) => /\d/.test(s) && /^[A-Z0-9][A-Z0-9\-/_.]{2,}$/i.test(s.replace(/\s/g, "")))
    || (all.match(/\bINV-[\w-]+/) || [""])[0];
  if (n) out.number = n.replace(/\s/g, "");
  for (const k of ["issueDate", "supplyDate", "dueDate"]) {
    const v = isoDate(near(rows, LABELS[k], (s) => DATE_RE.test(norm(s))));
    if (v) out[k] = v;
  }
  if (!out.issueDate) { const d = isoDate(all); if (d) out.issueDate = d; }
  const t = near(rows, LABELS.issueTime, (s) => TIME_RE.test(s)).match(TIME_RE);
  if (t) out.issueTime = `${t[1].padStart(2, "0")}:${t[2]}:${t[3] || "00"}`;

  // the services table
  const head = rows.findIndex((r) => TABLE_HEAD.test(r.text) && r.parts.length > 1);
  let partyEnd = head < 0 ? rows.length : head;
  // the party block ends at the first wide gap after its heading
  const ph = rows.findIndex((r) => BUYER_HEAD.test(r.text) || SELLER_HEAD.test(r.text));
  if (ph >= 0) for (let i = ph + 1; i < partyEnd; i++) if (rows[i].page !== rows[i - 1].page || rows[i - 1].y - rows[i].y > 30) { partyEnd = i; break; }
  const pl = partyLines(rows, 0, partyEnd);
  if (pl.buyer.length) {
    const p = partyFields(pl.buyer, BUYER_HEAD);
    const a = plainAddress(pl.buyer);
    for (const k of Object.keys(a)) if (!p[k]) p[k] = a[k];
    const buyer = {};
    for (const k of INVOICE_FIELDS) if (p[k]) buyer[k] = p[k];
    if (buyer.name && !/\p{L}{2}/u.test(buyer.name)) delete buyer.name;
    if (Object.keys(buyer).length) out.buyer = buyer;
  }
  if (pl.txn.length > 1) {
    const v = pl.txn.slice(1).find((l) => /\p{L}{2}/u.test(l) && !LABELS.payMethod.test(l));
    if (v) out.txn = v;
  }
  // subject: the line under the title, unless it is just the client's name
  const sub = rows[1] && rows[1].y > (rows[head]?.y ?? 0) && !Object.values(LABELS).some((re) => re.test(rows[1].text)) ? rows[1].text : "";
  if (sub && sub !== out.buyer?.name && !/\d{4}/.test(sub)) out.subject = sub;

  let after = rows.length;
  if (head >= 0) {
    const tb = readTable(rows, head, type);
    if (tb.items.length) { out.items = tb.items; out.priceBasis = tb.priceBasis; }
    after = tb.last;
  }

  const rate = all.match(/(?:ضريبة|VAT|Tax)[^\n%]*?(?:%\s*(\d{1,2}(?:\.\d+)?)|(\d{1,2}(?:\.\d+)?)\s*%)/i) || all.match(/%\s*(\d{1,2})\b|\b(\d{1,2})\s*%/);
  if (type !== "plain" && rate) out.vatRate = Number(rate[1] || rate[2]);
  const d = num(near(rows, LABELS.discount, isNum, { from: Math.max(0, after - 1) }));
  if (d) out.discount = d;
  const paid = num(near(rows, LABELS.paid, isNum, { from: Math.max(0, after - 1) }));
  if (paid) out.paid = paid;
  const pm = PAY_METHODS.find((m) => all.includes(m)) || near(rows, LABELS.payMethod, (s) => /\p{L}{3}/u.test(s) && !LABELS.payMethod.test(s) && !LABELS.dueDate.test(s));
  if (pm) out.payMethod = pm;
  const ni = rows.findIndex((r, i) => i >= after && /^(ملاحظات|Notes)(\s|:|$)/i.test(r.text));
  if (ni >= 0) {
    const first = rows[ni].text.replace(/^(ملاحظات|Notes)\s*:?\s*/i, "").replace(/\s*(ملاحظات|Notes)$/i, "");
    const more = rows.slice(ni + 1).filter((r) => !/PLAN C \/|\|\s*\d+\s*\/\s*\d+$/.test(r.text) && rows[ni].y - r.y < 80 && r.page === rows[ni].page).map((r) => r.text);
    const notes = [first, ...more].filter(Boolean).join(" ");
    if (notes) out.notes = notes;
  }
  return out;
}

export async function readInvoicePdf(file) {
  const isPdf = /pdf$/i.test(file.type) || /\.pdf$/i.test(file.name);
  if (!isPdf) return null;
  const { pdfjs, pageText } = await import("./pdfjs.js");
  const lib = await pdfjs();
  let task, doc;
  try {
    task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    doc = await task.promise;
  } catch (e) {
    if (/password/i.test(e?.name || e?.message || "")) throw new Error("الملف محمي بكلمة مرور. افتحه واحفظه بدون حماية ثم أعد المحاولة.");
    throw new Error("تعذر فتح الملف. تأكد أنه ملف PDF سليم.");
  }
  try {
    const meta = await doc.getMetadata().catch(() => null);
    const own = readKeywords(meta?.info?.Keywords);
    if (own) return own;
    const items = [];
    for (let n = 1; n <= Math.min(doc.numPages, 5); n++) {
      for (const it of await pageText(await doc.getPage(n))) items.push({ ...it, page: n });
    }
    const rows = toRows(items);
    if (!rows.length) return null;
    const found = parseInvoiceRows(rows);
    return found.items?.length || found.buyer || found.number ? found : null;
  } finally {
    task.destroy();
  }
}

// ---------- 3. Claude, for images and scans ----------
export const INVOICE_FULL_PROMPT = `أرفقت لك فاتورة. استخرج بياناتها كما هي مكتوبة، ولا تخمن أي قيمة.
أعد الرد ككتلة JSON واحدة فقط بهذا الشكل، بالأرقام الإنجليزية، واترك أي حقل غير موجود فارغا "" أو 0:
{"type":"standard","number":"","issueDate":"YYYY-MM-DD","issueTime":"HH:MM:SS","supplyDate":"YYYY-MM-DD","dueDate":"YYYY-MM-DD","subject":"","buyer":{"name":"","vat":"","cr":"","building":"","street":"","district":"","city":"","postal":""},"txn":"","items":[{"title":"","desc":"","qty":1,"price":0}],"priceBasis":"net","discount":0,"vatRate":15,"payMethod":"","paid":0,"notes":""}
type = standard للفاتورة الضريبية، simplified للفاتورة الضريبية المبسطة، plain للفاتورة بدون ضريبة.
buyer = المشتري أو العميل (وليس البائع). items = كل الخدمات أو البنود، price = سعر الوحدة كما هو مكتوب.
priceBasis = net إذا كان سعر الوحدة قبل الضريبة، gross إذا كان شاملا الضريبة.
discount = الخصم بالريال، paid = المبلغ المدفوع إن وجد، txn = وصف العملية في الفاتورة المبسطة.`;

export function parseFullReply(text) {
  const s = String(text || "");
  const a = s.indexOf("{"), z = s.lastIndexOf("}");
  if (a < 0 || z <= a) throw new Error("لم نجد البيانات في الرد. انسخ رد Claude كاملا ثم الصقه هنا.");
  let o;
  try { o = JSON.parse(s.slice(a, z + 1)); } catch { throw new Error("الرد غير مكتمل. انسخ رد Claude كاملا ثم الصقه هنا."); }
  const str = (v) => clean(norm(v ?? ""));
  const n = (v) => num(String(v ?? "")) || 0;
  const out = {};
  if (["standard", "simplified", "plain"].includes(o.type)) out.type = o.type;
  for (const k of ["number", "subject", "txn", "payMethod", "notes"]) if (str(o[k])) out[k] = str(o[k]);
  if (out.number) out.number = out.number.replace(/\s/g, "");
  for (const k of ["issueDate", "supplyDate", "dueDate"]) { const d = isoDate(str(o[k])); if (d) out[k] = d; }
  const t = str(o.issueTime).match(TIME_RE);
  if (t) out.issueTime = `${t[1].padStart(2, "0")}:${t[2]}:${t[3] || "00"}`;
  const b = {};
  for (const k of INVOICE_FIELDS) {
    let v = str(o.buyer?.[k]);
    if (["vat", "cr", "building", "postal", "secondary"].includes(k)) v = v.replace(/\s/g, "");
    if (v) b[k] = v;
  }
  if (Object.keys(b).length) out.buyer = b;
  const basis = o.priceBasis === "gross" || (!o.priceBasis && out.type === "simplified") ? "gross" : "net";
  const items = (Array.isArray(o.items) ? o.items : []).map((it) => ({ title: str(it.title), desc: str(it.desc), qty: n(it.qty) || 1, price: n(it.price), basis }))
    .filter((it) => it.title || it.price);
  if (items.length) { out.items = items; out.priceBasis = basis; }
  for (const k of ["discount", "paid"]) if (n(o[k])) out[k] = n(o[k]);
  if (n(o.vatRate)) out.vatRate = n(o.vatRate);
  if (!Object.keys(out).length) throw new Error("الرد لا يحتوي بيانات. تأكد أنك أرفقت الفاتورة في Claude.");
  return out;
}

// ---------- what goes into the editor ----------
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;

// unit price in the basis the target invoice type uses: standard and plain
// take prices before VAT, simplified takes prices including VAT
export function convertItems(items, targetType, rate) {
  const k = 1 + (Number(rate ?? VAT_RATE) || 0) / 100;
  return (items || []).map(({ basis, ...it }) => {
    let price = Number(it.price) || 0;
    if (targetType === "simplified" && basis === "net") price = r2(price * k);
    else if (targetType === "standard" && basis === "gross") price = r2(price / k);
    // plain: no VAT; a price that included VAT keeps the amount the client paid
    return { title: it.title || "", desc: it.desc || "", qty: it.qty === "" ? "" : Number(it.qty) || 1, price };
  });
}

const BUYER_LABELS = { name: "الاسم", vat: "الرقم الضريبي", cr: "السجل التجاري", building: "رقم المبنى", street: "الشارع", district: "الحي", city: "المدينة", postal: "الرمز البريدي" };
const blankItems = (items) => !(items || []).some((it) => it.title || Number(it.price));

// the rows of the review list: { key, label, value (shown), empty (the
// editor field is empty, so it is ticked by default) }
export function reviewRows(found, inv) {
  const rows = [];
  const add = (key, label, value, empty) => { if (value !== "" && value != null) rows.push({ key, label, value: String(value), empty }); };
  add("type", "نوع الفاتورة", { standard: "فاتورة ضريبية", simplified: "فاتورة ضريبية مبسطة", plain: "فاتورة" }[found.type] || "", false);
  add("number", "رقم الفاتورة", found.number, !inv.number);
  add("issueDate", "تاريخ الإصدار", found.issueDate, !inv.issueDate);
  add("issueTime", "وقت الإصدار", found.issueTime, !inv.issueTime);
  add("supplyDate", "تاريخ التوريد", found.supplyDate, !inv.supplyDate);
  add("subject", "موضوع الفاتورة", found.subject, !inv.subject);
  const b = found.buyer || {};
  for (const k of Object.keys(BUYER_LABELS)) add(`buyer.${k}`, `المشتري: ${BUYER_LABELS[k]}`, b[k], !inv.buyer?.[k]);
  add("txn", "وصف العملية", found.txn, !inv.txn);
  if (found.items?.length) {
    const list = found.items.map((it) => `${it.title || "بند"} × ${it.qty}`).join("، ");
    add("items", `الخدمات (${found.items.length})`, list, blankItems(inv.items));
  }
  add("discount", "الخصم", Number(found.discount) || "", !Number(inv.discount));
  add("vatRate", "نسبة الضريبة %", found.type === "plain" ? "" : found.vatRate, false);
  add("payMethod", "طريقة السداد", found.payMethod, !inv.payMethod);
  add("dueDate", "تاريخ الاستحقاق", found.dueDate, !inv.dueDate);
  add("paid", "المبلغ المدفوع", found.installments?.length ? "" : Number(found.paid) || "", !Number(inv.paid) && !(inv.installments || []).length);
  add("installments", "جدول الدفعات", found.installments?.length ? `${found.installments.length} دفعات` : "", !(inv.installments || []).length);
  add("notes", "ملاحظات", found.notes, !inv.notes);
  return rows;
}

// the change to the invoice for the ticked keys
export function applyImport(inv, found, keys) {
  const on = new Set(keys);
  const next = { ...inv, buyer: { ...inv.buyer } };
  const type = on.has("type") && found.type ? found.type : inv.type;
  next.type = type;
  for (const k of ["number", "issueDate", "issueTime", "supplyDate", "subject", "txn", "payMethod", "dueDate", "notes"]) {
    if (on.has(k) && found[k] != null) next[k] = found[k];
  }
  for (const k of Object.keys(BUYER_LABELS)) if (on.has(`buyer.${k}`) && found.buyer?.[k]) next.buyer[k] = found.buyer[k];
  for (const k of ["discount", "vatRate", "paid"]) if (on.has(k) && found[k] != null) next[k] = Number(found[k]) || 0;
  if (on.has("installments") && found.installments) next.installments = found.installments;
  if (on.has("items") && found.items?.length) {
    const rate = on.has("vatRate") && found.vatRate != null ? found.vatRate : inv.vatRate;
    // exact data from our own PDF: prices are already in that invoice's basis
    const basis = found.exact ? (found.type === "simplified" ? "gross" : "net") : null;
    next.items = convertItems(found.items.map((it) => ({ ...it, basis: basis || it.basis || found.priceBasis || "net" })), type, rate);
  }
  return next;
}
