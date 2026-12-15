// Reads a client's documents in the browser with pdf.js and picks out the
// fields the client form needs. Three separate readers, one per document:
//   cr      commercial registration certificate (Ministry of Commerce)
//   vat     VAT registration certificate (ZATCA)
//   address national address proof (SPL)
// Free forever: no server, no paid service. Scanned images are not read here;
// for tax invoices the form offers to read them with Claude instead (see
// INVOICE_PROMPT and src/lib/claude.js).
import { pdfjs, pageText } from "./pdfjs.js";

// pdf.js text items -> lines, top to bottom
export function itemsToLines(items) {
  const rows = [];
  for (const it of items) {
    const s = String(it.str || "");
    if (!s.trim()) continue;
    const y = Math.round(it.transform[5]);
    let row = rows.find((r) => Math.abs(r.y - y) <= 3);
    if (!row) rows.push((row = { y, parts: [] }));
    row.parts.push({ x: it.transform[4], s });
  }
  return rows
    .sort((a, b) => b.y - a.y)
    .map((r) => {
      const parts = r.parts.sort((a, b) => a.x - b.x).map((p) => p.s);
      const text = parts.join("");
      // Arabic lines read right to left
      const arabic = (text.match(/[؀-ۿ]/g) || []).length > text.length / 3;
      return (arabic ? parts.reverse() : parts).join(" ").replace(/\s+/g, " ").trim();
    });
}

export async function pdfText(file) {
  const lib = await pdfjs();
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  const lines = [];
  try {
    for (let n = 1; n <= Math.min(doc.numPages, 3); n++) {
      lines.push(...itemsToLines(await pageText(await doc.getPage(n))));
    }
  } finally {
    task.destroy();
  }
  return lines;
}

// Arabic-Indic digits and presentation forms -> plain text
export const norm = (s) => String(s || "").normalize("NFKC")
  .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
  .replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
  .replace(/[‎‏‪-‮]/g, "");

// the value after a label on the same line ("Label : value"), or the next line
function after(lines, labels) {
  for (let i = 0; i < lines.length; i++) {
    for (const l of labels) {
      const k = lines[i].indexOf(l);
      if (k < 0) continue;
      const v = lines[i].slice(k + l.length).replace(/^[\s:：.\-/]+/, "").trim();
      if (v) return v;
      if (lines[i + 1]) return lines[i + 1].trim();
    }
  }
  return "";
}
// numbers printed one digit per box ("4 1 7 8") count as one number
const joinBoxes = (s) => norm(s).replace(/\b\d(?:\s\d\b){2,}/g, (m) => m.replace(/\s/g, ""));
const digits = (s, n) => (joinBoxes(s).match(new RegExp(`\\b\\d{${n}}\\b`)) || [""])[0];
const prep = (raw) => raw.map(norm).filter(Boolean);
export const clean = (s) => s.replace(/\s+/g, " ").trim();

// ---- commercial registration: { name, cr } ----
export function parseCR(rawLines) {
  const lines = prep(rawLines);
  const all = lines.join("\n");
  const out = {};
  const cr = digits(after(lines, ["National Number", "Unified Number", "CR Number", "Commercial Registration No", "الرقم الوطني الموحد", "رقم السجل التجاري", "الرقم الموحد"]), 10)
    || (joinBoxes(all).match(/\b7\d{9}\b/) || [""])[0];
  if (cr) out.cr = cr;

  let name = after(lines, ["الاسم التجاري", "اسم المنشأة", "Trade Name", "Establishment Name", "Company Name"]);
  if (!name) {
    // English certificate: the name sits under the title
    const t = lines.findIndex((l) => /Commercial Registration Certificate|شهادة السجل التجاري/i.test(l));
    const end = lines.findIndex((l, i) => i > t && /National Number|الرقم الوطني/.test(l));
    if (t >= 0 && end > t) name = lines.slice(t + 1, end).filter((l) => !/Basic data|البيانات الأساسية/i.test(l)).join(" ");
  }
  if (name) out.name = clean(name);
  return out;
}

// ---- VAT registration certificate: { name, vat } ----
export function parseVAT(rawLines) {
  const lines = prep(rawLines);
  const out = {};
  const labelled = joinBoxes(after(lines, ["رقم التسجيل الضريبي", "الرقم الضريبي", "رقم تسجيل ضريبة القيمة المضافة", "VAT Registration Number", "VAT Number", "Tax Registration Number", "TRN"]));
  const vat = (labelled.replace(/\s/g, "").match(/3\d{13}3/) || joinBoxes(lines.join("\n")).replace(/(\d) (?=\d)/g, "$1").match(/\b3\d{13}3\b/) || [""])[0];
  if (vat) out.vat = vat;
  const name = after(lines, ["اسم المكلف", "اسم المنشأة", "اسم الشركة", "Taxpayer Name", "Entity Name", "Company Name", "Name of Taxpayer"]);
  if (name && !/^\d+$/.test(name)) out.name = clean(name);
  return out;
}

// ---- national address: { name, building, street, district, city, postal, secondary } ----
export function parseAddress(rawLines) {
  const lines = prep(rawLines);
  const out = {};
  const name = after(lines, ["الاسم"]) || after(lines, ["Name"]);
  if (name) out.name = clean(name);
  const b = digits(after(lines, ["Building No", "Building Number", "رقم المبنى"]), 4);
  if (b) out.building = b;
  const p = digits(after(lines, ["Postal Code", "الرمز البريدي"]), 5);
  if (p) out.postal = p;
  const sec = digits(after(lines, ["Secondary No", "Additional No", "الرقم الفرعي", "الرقم الإضافي"]), 4);
  if (sec) out.secondary = sec;
  const strip = (s) => s.replace(/\b\d+\b/g, "").replace(/\s+/g, " ").trim();
  const street = strip(after(lines, ["الشارع", "Street"]));
  if (street && !/^(Street|الشارع)$/.test(street)) out.street = street;
  const district = strip(after(lines, ["الحي", "District"]));
  if (district && !/^(District|الحي)$/.test(district)) out.district = district;
  const city = strip(after(lines, ["المدينة", "City"]));
  if (city && !/^(City|المدينة)$/.test(city)) out.city = city;
  return out;
}

// what each button reads, and the field that proves it is the right file
export const DOC_KINDS = {
  cr: { label: "السجل التجاري", parse: parseCR, key: "cr", fields: ["name", "cr"] },
  vat: { label: "شهادة التسجيل الضريبي", parse: parseVAT, key: "vat", fields: ["name", "vat"] },
  address: { label: "العنوان الوطني", parse: parseAddress, key: ["building", "postal"], fields: ["building", "street", "district", "city", "postal", "secondary"] },
};

export async function readDocFile(file, kind) {
  const k = DOC_KINDS[kind];
  if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) {
    throw new Error(`اختر ملف ${k.label} بصيغة PDF الأصلية. الصور والملفات الممسوحة لا تُقرأ.`);
  }
  let lines;
  try {
    lines = await pdfText(file);
  } catch (e) {
    if (/password/i.test(e?.name || e?.message || "")) throw new Error("الملف محمي بكلمة مرور. افتحه واحفظه بدون حماية ثم أعد المحاولة.");
    throw new Error("تعذر فتح الملف. تأكد أنه ملف PDF سليم.");
  }
  if (!lines.length) throw new Error("الملف لا يحتوي نصا قابلا للقراءة (ربما صورة ممسوحة). أدخل البيانات يدويا.");
  const found = k.parse(lines);
  const keys = [].concat(k.key);
  if (!keys.some((x) => found[x])) throw new Error(`لم نجد بيانات ${k.label} في هذا الملف. تأكد أنك اخترت الملف الصحيح.`);
  return found;
}

export const FIELD_LABELS = {
  name: "الاسم", cr: "السجل التجاري", vat: "الرقم الضريبي", building: "رقم المبنى", street: "الشارع",
  district: "الحي", city: "المدينة", postal: "الرمز البريدي", secondary: "الرقم الفرعي",
  phone: "الجوال", email: "البريد",
};

// ---- tax invoice: { seller: {...}, buyer: {...} } ----
// Saudi tax invoices name both parties. The reader splits the text at the
// buyer / seller headings and reads each part on its own; the person picks
// which side is the client. Side-by-side layouts may mix the two, so the
// form always asks for a check before saving.
export const INVOICE_FIELDS = ["name", "vat", "cr", "building", "street", "district", "city", "postal", "secondary", "phone", "email"];
export const BUYER_HEAD = /(بيانات\s*)?(المشتري|العميل|المستفيد|فاتورة\s*(إلى|الى))|\b(Buyer|Customer|Bill(ed)?\s*To|Sold\s*To|Client)\b/i;
export const SELLER_HEAD = /(بيانات\s*)?(البائع|المورد|مقدم\s*الخدمة)|\b(Seller|Supplier|Vendor)\b/i;
export const TABLE_HEAD = /(الوصف|البيان|الكمية|سعر\s*الوحدة)|\b(Description|Qty|Quantity|Unit\s*Price)\b/i;
const VAT_RE = /3\d{13}3/;
const vatIn = (s) => (joinBoxes(s).replace(/(\d)[\s-]+(?=\d)/g, "$1").match(VAT_RE) || [""])[0];

// value after a label given as a regular expression, same line or the next
function afterRe(lines, re) {
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (!m) continue;
    const v = lines[i].slice(m.index + m[0].length).replace(/^[\s:：.\-/]+/, "").trim();
    if (v) return v;
    if (lines[i + 1]) return lines[i + 1].trim();
  }
  return "";
}

export function partyFields(lines, head) {
  const out = {};
  const block = lines.join("\n");
  const vat = vatIn(afterRe(lines, /(الرقم\s*الضريبي|رقم\s*التسجيل\s*الضريبي|رقم\s*تسجيل\s*ضريبة\s*القيمة\s*المضافة|VAT\s*(Registration\s*)?(No\.?|Number)?|Tax\s*(Registration\s*)?(No\.?|Number)|TRN)/i)) || vatIn(block);
  if (vat) out.vat = vat;
  const crText = joinBoxes(afterRe(lines, /(السجل\s*التجاري|رقم\s*السجل|الرقم\s*الوطني\s*الموحد|الرقم\s*الموحد|\bC\.?\s?R\.?(\s*No\.?)?(?=[\s:]|$)|Commercial\s*Reg\w*(\s*No\.?)?)/i)).replace(/\s/g, "");
  const cr = (crText.match(/\d{10}/) || [""])[0];
  if (cr && !vat.includes(cr)) out.cr = cr;

  let name = after(lines, ["اسم المنشأة", "اسم الشركة", "اسم المشتري", "اسم العميل", "اسم البائع", "اسم المورد", "الاسم", "Company Name", "Customer Name", "Buyer Name", "Seller Name", "Name"]);
  if (!name && head) {
    // "المشتري: شركة ..." or the first plain line under the heading
    const m = lines[0].match(head);
    const rest = m ? lines[0].slice(m.index + m[0].length).replace(/^[\s:：.\-/]+/, "").trim() : "";
    name = rest || lines.slice(1, 4).find((l) => /\p{L}{2}/u.test(l) && !/\d{3}/.test(l) && !/[:：]/.test(l)) || "";
  }
  if (name && !/^\d+$/.test(name) && !VAT_RE.test(name.replace(/\s/g, ""))) out.name = clean(name.replace(/\s*(الرقم الضريبي|VAT).*$/i, ""));

  const addr = parseAddress(lines);
  for (const k of ["building", "street", "district", "city", "postal", "secondary"]) if (addr[k]) out[k] = addr[k];
  const phone = (block.replace(/[\s-]/g, "").match(/(\+?966|0)5\d{8}/) || [""])[0];
  if (phone) out.phone = phone;
  const email = (block.match(/[\w.+-]+@[\w-]+\.[\w.-]+/) || [""])[0];
  if (email) out.email = email;
  return out;
}

export function parseInvoice(rawLines) {
  const lines = prep(rawLines);
  const end = (from) => {
    const t = lines.findIndex((l, i) => i > from && TABLE_HEAD.test(l));
    return t < 0 ? lines.length : t;
  };
  const b = lines.findIndex((l) => BUYER_HEAD.test(l) && !SELLER_HEAD.test(l));
  const s = lines.findIndex((l) => SELLER_HEAD.test(l) && !BUYER_HEAD.test(l));
  let seller = [], buyer = [];
  if (b >= 0 && s >= 0) {
    if (s < b) { seller = lines.slice(s, b); buyer = lines.slice(b, end(b)); }
    else { buyer = lines.slice(b, s); seller = lines.slice(s, end(s)); }
  } else if (b >= 0) {
    seller = lines.slice(0, b); buyer = lines.slice(b, end(b));
  } else if (s >= 0) {
    seller = lines.slice(s, end(s));
  }
  const out = {
    seller: seller.length ? partyFields(seller, SELLER_HEAD) : {},
    buyer: buyer.length ? partyFields(buyer, BUYER_HEAD) : {},
  };
  // no headings, or one side lost its VAT number to a two-column layout:
  // the first VAT number printed is the seller's, the next one the buyer's
  const all = [...new Set((joinBoxes(lines.join("\n")).replace(/(\d)[\s-]+(?=\d)/g, "$1").match(/3\d{13}3/g) || []))];
  if (!out.seller.vat && all[0] && all[0] !== out.buyer.vat) out.seller.vat = all[0];
  if (!out.buyer.vat) { const v = all.find((x) => x !== out.seller.vat); if (v) out.buyer.vat = v; }
  return out;
}

const hasAny = (p) => Object.values(p || {}).some(Boolean);

// reads a tax invoice PDF in the browser. Returns null when the file is an
// image or a scan, so the caller can offer the Claude route instead.
export async function readInvoiceFile(file) {
  const isPdf = /pdf$/i.test(file.type) || /\.pdf$/i.test(file.name);
  if (!isPdf) return null;
  let lines;
  try {
    lines = await pdfText(file);
  } catch (e) {
    if (/password/i.test(e?.name || e?.message || "")) throw new Error("الملف محمي بكلمة مرور. افتحه واحفظه بدون حماية ثم أعد المحاولة.");
    throw new Error("تعذر فتح الملف. تأكد أنه ملف PDF سليم.");
  }
  if (!lines.length) return null;
  const found = parseInvoice(lines);
  return hasAny(found.seller) || hasAny(found.buyer) ? found : null;
}

// the message sent to Claude with the invoice image attached
export const INVOICE_PROMPT = `أرفقت لك فاتورة ضريبية سعودية. استخرج بيانات الطرفين (البائع والمشتري) كما هي مكتوبة في الفاتورة، ولا تخمن أي قيمة.
أعد الرد ككتلة JSON واحدة فقط بهذا الشكل، بالأرقام الإنجليزية، واترك أي حقل غير موجود فارغا "":
{"seller":{"name":"","vat":"","cr":"","building":"","street":"","district":"","city":"","postal":"","secondary":"","phone":"","email":""},"buyer":{"name":"","vat":"","cr":"","building":"","street":"","district":"","city":"","postal":"","secondary":"","phone":"","email":""}}
name = الاسم كما في الفاتورة، vat = الرقم الضريبي (15 رقما)، cr = السجل التجاري أو الرقم الوطني الموحد (10 أرقام)، building = رقم المبنى، postal = الرمز البريدي، secondary = الرقم الفرعي.`;

// Claude's reply (pasted by the person) -> { seller, buyer }
export function parseClaudeReply(text) {
  const s = String(text || "");
  const a = s.indexOf("{"), z = s.lastIndexOf("}");
  if (a < 0 || z <= a) throw new Error("لم نجد البيانات في الرد. انسخ رد Claude كاملا ثم الصقه هنا.");
  let obj;
  try { obj = JSON.parse(s.slice(a, z + 1)); } catch { throw new Error("الرد غير مكتمل. انسخ رد Claude كاملا ثم الصقه هنا."); }
  const pick = (p) => {
    const o = {};
    for (const k of INVOICE_FIELDS) {
      let v = clean(norm(p?.[k] ?? ""));
      if (["vat", "cr", "building", "postal", "secondary"].includes(k)) v = v.replace(/\s/g, "");
      if (v) o[k] = v;
    }
    return o;
  };
  const out = obj.seller || obj.buyer ? { seller: pick(obj.seller), buyer: pick(obj.buyer) } : { seller: {}, buyer: pick(obj) };
  if (!hasAny(out.seller) && !hasAny(out.buyer)) throw new Error("الرد لا يحتوي بيانات. تأكد أنك أرفقت صورة الفاتورة في Claude.");
  return out;
}
