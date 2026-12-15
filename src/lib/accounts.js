// Accounts: who owes PLAN C (debtors, مدين) and whom PLAN C owes (creditors,
// دائن). Sales invoices are read as they are from the invoices collection,
// with the payments already recorded on them, so nothing is typed twice.
// The entries collection holds only what the invoices don't: purchase and
// expense bills, receipts (سند قبض), payments (سند صرف) and opening balances.
// Archiving an entry or an invoice only files it away: it still counts.
import { invoiceTotals, paymentSummary } from "./invoice.js";

export const ENTRY_KINDS = [
  { id: "bill", label: "فاتورة مشتريات / مصروف", short: "مشتريات", prefix: "BILL", party: "supplier", hint: "فاتورة من مورد أو مصروف: مصور، إيجار معدات، اشتراك، إعلان..." },
  { id: "receipt", label: "سند قبض", short: "قبض", prefix: "RV", party: "client", hint: "مبلغ استلمته من عميل ولم تسجله على فاتورته." },
  { id: "payment", label: "سند صرف", short: "صرف", prefix: "PV", party: "supplier", hint: "مبلغ دفعته لمورد عن فاتورة مشتريات سابقة." },
  { id: "opening", label: "رصيد افتتاحي", short: "افتتاحي", prefix: "OB", party: "any", hint: "دين قديم قبل استخدام التطبيق، لعميل أو لمورد." },
];
export const kindOf = (id) => ENTRY_KINDS.find((k) => k.id === id) || ENTRY_KINDS[0];
export const SALES = { id: "sale", label: "فاتورة مبيعات", short: "مبيعات" };

export const EXPENSE_CATEGORIES = [
  "تصوير ومصورون", "معدات وإيجار معدات", "إعلانات ممولة", "برامج واشتراكات", "إيجار مكتب",
  "رواتب وأجور", "مواصلات وسفر", "طباعة", "رسوم حكومية", "أخرى",
];
export const PARTY_TYPES = [{ id: "client", label: "عميل" }, { id: "supplier", label: "مورد" }];

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const normName = (s) => String(s || "").trim().replace(/\s+/g, " ");
export const ksaToday = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);

// next number in a kind's yearly series: BILL-2026-0001, RV-2026-0001...
export function nextEntryNumber(entries, kind, year) {
  const pre = `${kindOf(kind).prefix}-${year}-`;
  const max = (entries || []).reduce((m, e) => {
    const s = String(e.number || "");
    const n = s.startsWith(pre) ? parseInt(s.slice(pre.length), 10) : NaN;
    return Number.isFinite(n) && n > m ? n : m;
  }, 0);
  return pre + String(max + 1).padStart(4, "0");
}

export function newEntry(kind, entries, from = {}) {
  const date = ksaToday();
  const k = kindOf(kind);
  return {
    kind,
    number: nextEntryNumber(entries, kind, date.slice(0, 4)),
    date,
    partyType: k.party === "any" ? "client" : k.party,
    partyName: "",
    ref: "",
    category: kind === "bill" ? EXPENSE_CATEGORIES[0] : "",
    desc: "",
    amount: 0,
    vat: 0,
    paid: 0,
    paidDate: "",
    dueDate: "",
    method: "تحويل بنكي",
    notes: "",
    files: [],
    archived: false,
    ...from,
  };
}

// VAT inside an amount that includes it (15%: amount × 15 / 115)
export const vatInside = (amount, rate = 15) => r2((Number(amount) || 0) * rate / (100 + rate));

// a bill: what is left to pay on it
export function billSummary(e) {
  const total = r2(e.amount);
  const paid = r2(Math.max(0, Number(e.paid) || 0));
  return { total, paid, remaining: r2(Math.max(0, total - paid)), full: total > 0 && paid >= total };
}
export function billStatus(e) {
  const b = billSummary(e);
  return b.full ? "مدفوعة" : b.paid > 0 ? "مدفوعة جزئيا" : "غير مدفوعة";
}

// sales invoices that count: issued or paid (drafts are not owed yet)
export const liveInvoices = (invoices) => (invoices || []).filter((i) => i.status && i.status !== "draft");

// the movements of one party, oldest first. Client: debit = they owe us more.
// Supplier: credit = we owe them more.
export function partyLines(type, name, { invoices = [], entries = [] }) {
  const key = normName(name);
  const lines = [];
  const add = (l) => lines.push({ ...l, debit: r2(l.debit), credit: r2(l.credit) });
  for (const e of entries) {
    if (e.partyType !== type || normName(e.partyName) !== key) continue;
    const amt = r2(e.amount);
    if (e.kind === "opening") add({ date: e.date, ref: e.number, desc: "رصيد افتتاحي" + (e.desc ? ` · ${e.desc}` : ""), debit: type === "client" ? amt : 0, credit: type === "supplier" ? amt : 0, link: `/entry/${e.id}` });
    else if (e.kind === "receipt" && type === "client") add({ date: e.date, ref: e.number, desc: "سند قبض" + (e.desc ? ` · ${e.desc}` : ""), debit: 0, credit: amt, link: `/entry/${e.id}` });
    else if (e.kind === "bill" && type === "supplier") {
      add({ date: e.date, ref: e.ref || e.number, desc: [e.category, e.desc].filter(Boolean).join(" · ") || "فاتورة مشتريات", debit: 0, credit: amt, due: e.dueDate || e.date, link: `/entry/${e.id}` });
      const p = billSummary(e).paid;
      if (p > 0) add({ date: e.paidDate || e.date, ref: e.ref || e.number, desc: "مدفوع على الفاتورة", debit: p, credit: 0, link: `/entry/${e.id}` });
    } else if (e.kind === "payment" && type === "supplier") add({ date: e.date, ref: e.number, desc: "سند صرف" + (e.desc ? ` · ${e.desc}` : ""), debit: amt, credit: 0, link: `/entry/${e.id}` });
  }
  if (type === "client") {
    for (const inv of liveInvoices(invoices)) {
      if (normName(inv.buyer?.name) !== key) continue;
      const T = invoiceTotals(inv);
      add({ date: inv.issueDate, ref: inv.number, desc: "فاتورة مبيعات" + (inv.subject ? ` · ${inv.subject}` : ""), debit: T.total, credit: 0, due: inv.dueDate || inv.issueDate, link: `/invoice/${inv.id}` });
      const inst = Array.isArray(inv.installments) ? inv.installments : [];
      if (inst.length) {
        for (const x of inst) if (x.paid) add({ date: x.paidDate || inv.issueDate, ref: inv.number, desc: `دفعة: ${x.label || ""}`.trim(), debit: 0, credit: Number(x.amount) || 0, link: `/invoice/${inv.id}` });
      } else {
        const P = paymentSummary(inv, T);
        if (P.paid > 0) add({ date: inv.paidDate || inv.issueDate, ref: inv.number, desc: "مدفوع على الفاتورة", debit: 0, credit: P.paid, link: `/invoice/${inv.id}` });
      }
    }
  }
  // same day: what is owed before what is paid
  const owes = (l) => (type === "client" ? l.debit : l.credit) > 0 ? 0 : 1;
  return lines.sort((a, b) => String(a.date).localeCompare(String(b.date)) || owes(a) - owes(b));
}

// statement for a period: the balance brought forward, the lines inside it
// with a running balance, and the closing balance. Balance > 0 means the
// client owes us, or we owe the supplier.
export function statement(type, name, data, from = "", to = "") {
  const sign = type === "client" ? 1 : -1; // debit - credit, or credit - debit
  const all = partyLines(type, name, data);
  let opening = 0;
  const rows = [];
  for (const l of all) {
    const delta = sign * (l.debit - l.credit);
    if (from && l.date < from) { opening = r2(opening + delta); continue; }
    if (to && l.date > to) continue;
    rows.push(l);
  }
  let bal = opening;
  for (const l of rows) { bal = r2(bal + sign * (l.debit - l.credit)); l.balance = bal; }
  return {
    opening,
    rows,
    debit: r2(rows.reduce((s, l) => s + l.debit, 0)),
    credit: r2(rows.reduce((s, l) => s + l.credit, 0)),
    closing: bal,
  };
}

// what is still open, oldest first: payments go to the oldest debts (FIFO)
export function aging(type, name, data, today = ksaToday()) {
  const lines = partyLines(type, name, data);
  const owed = type === "client" ? (l) => l.debit : (l) => l.credit;
  const paidOf = type === "client" ? (l) => l.credit : (l) => l.debit;
  const debts = lines.filter((l) => owed(l) > 0).map((l) => ({ due: l.due || l.date, left: owed(l) }));
  let pool = r2(lines.reduce((s, l) => s + paidOf(l), 0));
  for (const d of debts.sort((a, b) => a.due.localeCompare(b.due))) {
    const use = Math.min(pool, d.left);
    d.left = r2(d.left - use);
    pool = r2(pool - use);
  }
  const b = { current: 0, d30: 0, d60: 0, d90: 0, older: 0 };
  let oldest = "";
  for (const d of debts) {
    if (d.left <= 0) continue;
    if (!oldest || d.due < oldest) oldest = d.due;
    const late = daysBetween(d.due, today);
    const k = late <= 0 ? "current" : late <= 30 ? "d30" : late <= 60 ? "d60" : late <= 90 ? "d90" : "older";
    b[k] = r2(b[k] + d.left);
  }
  const overdue = r2(b.d30 + b.d60 + b.d90 + b.older);
  return { ...b, overdue, oldest, credit: pool }; // credit: paid in advance
}

// every party of a type with any movement, and its balance
export function partyNames(type, { invoices = [], entries = [] }) {
  const names = new Map();
  const seen = (n) => { const k = normName(n); if (k && !names.has(k)) names.set(k, k); };
  for (const e of entries) if (e.partyType === type) seen(e.partyName);
  if (type === "client") for (const i of liveInvoices(invoices)) seen(i.buyer?.name);
  return [...names.values()];
}

export function balances(type, data, today = ksaToday()) {
  return partyNames(type, data).map((name) => {
    const s = statement(type, name, data);
    const a = aging(type, name, data, today);
    const last = s.rows.length ? s.rows[s.rows.length - 1].date : "";
    return { name, balance: s.closing, debit: s.debit, credit: s.credit, ...a, last, count: s.rows.length };
  }).sort((x, y) => y.balance - x.balance || x.name.localeCompare(y.name, "ar"));
}

export function totals(data, today = ksaToday()) {
  const c = balances("client", data, today), s = balances("supplier", data, today);
  const pos = (rows, k) => r2(rows.reduce((t, r) => t + Math.max(0, r[k]), 0));
  const receivable = pos(c, "balance"), payable = pos(s, "balance");
  return { receivable, payable, net: r2(receivable - payable), lateIn: pos(c, "overdue"), lateOut: pos(s, "overdue") };
}

// one register for everything: sales invoices and entries, newest first
export function registerRows({ invoices = [], entries = [] }) {
  const rows = [];
  for (const inv of invoices) {
    if (inv.status === "draft") continue;
    const T = invoiceTotals(inv), P = paymentSummary(inv, T);
    rows.push({
      key: "i" + inv.id, kind: "sale", kindLabel: SALES.short, date: inv.issueDate, number: inv.number, party: inv.buyer?.name || inv.txn || "",
      partyType: "client", desc: inv.subject || "", category: "", amount: T.total, vat: T.vat, remaining: P.remaining,
      status: P.full ? "مدفوعة" : P.paid > 0 ? "مدفوعة جزئيا" : "غير مدفوعة", files: 0, archived: !!inv.archived, link: `/invoice/${inv.id}`,
    });
  }
  for (const e of entries) {
    const k = kindOf(e.kind), b = e.kind === "bill" ? billSummary(e) : null;
    rows.push({
      key: "e" + e.id, kind: e.kind, kindLabel: k.short, date: e.date, number: e.number, ref: e.ref || "", party: e.partyName || "",
      partyType: e.partyType, desc: e.desc || "", category: e.category || "", amount: r2(e.amount), vat: e.kind === "bill" ? r2(e.vat) : 0,
      remaining: b ? b.remaining : 0, status: b ? billStatus(e) : "", files: (e.files || []).length, archived: !!e.archived, link: `/entry/${e.id}`,
    });
  }
  return rows.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.number).localeCompare(String(a.number)));
}

// VAT for a period: on sales (output) minus on purchases (input). A guide for
// the return, not the return itself.
export function vatSummary({ invoices = [], entries = [] }, from = "", to = "") {
  const inP = (d) => (!from || d >= from) && (!to || d <= to);
  let sales = 0, salesVat = 0, buys = 0, buysVat = 0;
  for (const inv of liveInvoices(invoices)) {
    if (!inP(inv.issueDate)) continue;
    const T = invoiceTotals(inv);
    sales += T.taxable; salesVat += T.vat;
  }
  for (const e of entries) {
    if (e.kind !== "bill" || !inP(e.date)) continue;
    buys += r2(e.amount) - r2(e.vat); buysVat += r2(e.vat);
  }
  return { sales: r2(sales), salesVat: r2(salesVat), buys: r2(buys), buysVat: r2(buysVat), net: r2(salesVat - buysVat) };
}

export function expensesByCategory(entries, from = "", to = "") {
  const m = new Map();
  for (const e of entries || []) {
    if (e.kind !== "bill" || (from && e.date < from) || (to && e.date > to)) continue;
    const k = e.category || "أخرى";
    m.set(k, r2((m.get(k) || 0) + r2(e.amount)));
  }
  return [...m.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);
}

// ---- sending: WhatsApp and email open with the text ready; neither can
// attach a file, so the PDF goes through the device's share sheet.
export function waPhone(phone) {
  let d = String(phone || "").split(/[,،/|\n]+/)[0].replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  if (d.startsWith("00")) d = d.slice(2);
  if (/^05\d{8}$/.test(d)) d = "966" + d.slice(1);
  else if (/^5\d{8}$/.test(d)) d = "966" + d;
  return d.length >= 8 ? d : "";
}
export const waLink = (phone, text) => `https://wa.me/${waPhone(phone)}?text=${encodeURIComponent(text)}`;
export const mailLink = (email, subject, body) => `mailto:${encodeURIComponent(String(email || "").trim()).replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

const fmt2 = (n) => r2(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function statementMessage(type, name, st, period = "") {
  const who = normName(name);
  if (type === "client") {
    return st.closing > 0
      ? `السلام عليكم ${who}،\nنرفق لكم كشف حسابكم لدى PLAN C${period ? ` (${period})` : ""}.\nالرصيد المستحق: ${fmt2(st.closing)} ريال سعودي.\nشاكرين تعاونكم.`
      : `السلام عليكم ${who}،\nنرفق لكم كشف حسابكم لدى PLAN C${period ? ` (${period})` : ""}.\nلا يوجد رصيد مستحق. شكرا لكم.`;
  }
  return `السلام عليكم ${who}،\nنرفق لكم كشف الحساب بيننا${period ? ` (${period})` : ""}.\nالرصيد لكم حسب سجلاتنا: ${fmt2(st.closing)} ريال سعودي.\nنرجو المطابقة وإفادتنا بأي ملاحظة.`;
}
