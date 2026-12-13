// Client management (CRM): stages, sources, tags, follow-up tasks, an
// activity log, and everything PLAN C has with a client in one place.
// Nothing here is typed twice: quotes, invoices, NDAs and accounts entries
// stay in their own collections and are found by the client's names (the
// same name matching the accounts section uses). Pure functions, tested in node.
import { statement, aging, normName, ksaToday, liveInvoices } from "./accounts.js";
import { invoiceTotals } from "./invoice.js";

export const STAGES = [
  { id: "lead", label: "عميل محتمل", short: "محتمل" },
  { id: "quoted", label: "تم إرسال العرض", short: "عرض مرسل" },
  { id: "approved", label: "معتمد", short: "معتمد" },
  { id: "production", label: "قيد الإنتاج", short: "إنتاج" },
  { id: "delivered", label: "تم التسليم", short: "تسليم" },
  { id: "paid", label: "مدفوع بالكامل", short: "مدفوع" },
];
export const LOST = { id: "lost", label: "لم يتم / مؤجل", short: "لم يتم" };
export const ALL_STAGES = [...STAGES, LOST];
export const stageOf = (id) => ALL_STAGES.find((s) => s.id === id) || STAGES[0];
export const stageIndex = (id) => STAGES.findIndex((s) => s.id === (id || "lead"));

export const SOURCES = [
  { id: "instagram", label: "إنستقرام" },
  { id: "tiktok", label: "تيك توك" },
  { id: "snapchat", label: "سناب شات" },
  { id: "x", label: "إكس (تويتر)" },
  { id: "whatsapp", label: "واتساب" },
  { id: "referral", label: "توصية من عميل" },
  { id: "website", label: "الموقع الإلكتروني" },
  { id: "google", label: "بحث قوقل / خرائط" },
  { id: "ads", label: "إعلان ممول" },
  { id: "event", label: "فعالية / معرض" },
  { id: "partner", label: "شركة شريكة" },
  { id: "repeat", label: "عميل سابق" },
  { id: "other", label: "أخرى" },
];
export const sourceLabel = (id) => SOURCES.find((s) => s.id === id)?.label || "—";

export const ACTIVITY_KINDS = [
  { id: "note", label: "ملاحظة", ic: "📝" },
  { id: "call", label: "مكالمة", ic: "📞" },
  { id: "whatsapp", label: "واتساب", ic: "💬" },
  { id: "email", label: "بريد", ic: "✉️" },
  { id: "meeting", label: "اجتماع", ic: "🤝" },
  { id: "stage", label: "تغيير المرحلة", ic: "➜" },
  { id: "task", label: "مهمة", ic: "✓" },
];
export const activityKind = (id) => ACTIVITY_KINDS.find((k) => k.id === id) || ACTIVITY_KINDS[0];
export const MAX_ACTIVITY = 300;

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------------------------------------------------------------- names
// A client is found in invoices, NDAs and accounts by its name, its brand
// and any other name written on its documents (aliases).
export function namesOf(c) {
  const out = [];
  for (const n of [c?.name, c?.brand, ...(c?.aliases || [])]) {
    const k = normName(n);
    if (k && !out.includes(k)) out.push(k);
  }
  return out;
}
const has = (names, n) => names.includes(normName(n));

export const parseTags = (s) => [...new Set(String(s || "").split(/[,،#\n]+/).map((t) => t.trim()).filter(Boolean))];

// ---------------------------------------------------------------- related docs
export function relatedOf(c, { quotes = [], invoices = [], ndas = [], entries = [] }) {
  const names = namesOf(c);
  const ids = c?.quoteIds || [];
  return {
    names,
    quotes: quotes.filter((q) => q.data && (ids.includes(q.id) || has(names, q.data.client) || has(names, q.client))),
    invoices: invoices.filter((i) => has(names, i.buyer?.name)),
    ndas: ndas.filter((n) => has(names, n.client?.name)),
    entries: entries.filter((e) => e.partyType === "client" && has(names, e.partyName)),
  };
}

// the client's account from the accounts section: every name's statement,
// lines merged in date order with one running balance
export function ledgerOf(c, data, today = ksaToday()) {
  const names = namesOf(c);
  let rows = [], debit = 0, credit = 0, overdue = 0, advance = 0, oldest = "";
  for (const n of names) {
    const s = statement("client", n, data);
    rows = rows.concat(s.rows.map((r) => ({ ...r, party: n })));
    debit += s.debit; credit += s.credit;
    const a = aging("client", n, data, today);
    overdue += a.overdue; advance += a.credit;
    if (a.oldest && (!oldest || a.oldest < oldest)) oldest = a.oldest;
  }
  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || (a.debit > 0 ? -1 : 1));
  let bal = 0;
  rows = rows.map((r) => { bal = r2(bal + r.debit - r.credit); return { ...r, balance: bal }; });
  // each name is aged on its own; money paid under one name (an advance there)
  // still pays the client's late debts under another
  const late = r2(Math.max(0, Math.min(bal, overdue - advance)));
  return { rows, debit: r2(debit), credit: r2(credit), balance: bal, overdue: late, advance: r2(Math.max(0, -bal)), oldest: late > 0 ? oldest : "" };
}

// money with a client: quotes (offered / approved), invoiced, paid, balance
export function moneyOf(rel, ledger) {
  const live = rel.quotes.filter((q) => q.status !== "draft");
  const offered = r2(live.reduce((s, q) => s + (Number(q.total) || 0), 0));
  const approved = r2(rel.quotes.filter((q) => q.status === "approved").reduce((s, q) => s + (Number(q.total) || 0), 0));
  const open = r2(rel.quotes.filter((q) => q.status === "sent").reduce((s, q) => s + (Number(q.total) || 0), 0));
  const inv = liveInvoices(rel.invoices);
  const invoiced = r2(inv.reduce((s, i) => s + invoiceTotals(i).total, 0));
  return { offered, approved, open, invoiced, paid: ledger.credit, balance: ledger.balance, overdue: ledger.overdue };
}

// a stage that the documents point to, when it is further than the one set.
// It is only a suggestion: the team decides.
export function suggestStage(c, rel, ledger) {
  const cur = stageIndex(c?.stage);
  const inv = liveInvoices(rel.invoices);
  let s = "lead";
  if (rel.quotes.some((q) => q.status && q.status !== "draft")) s = "quoted";
  if (rel.quotes.some((q) => q.status === "approved")) s = "approved";
  if (inv.length) s = "delivered";
  if (inv.length && ledger.balance <= 0) s = "paid";
  if (c?.stage === "lost") return null;
  return stageIndex(s) > cur ? s : null;
}

// ---------------------------------------------------------------- tasks
export const newTask = (from = {}) => ({ id: rid(), title: "", due: ksaToday(), time: "", done: false, doneAt: "", owner: "", note: "", ...from });

export function taskState(t, today = ksaToday()) {
  if (t.done) return "done";
  if (!t.due) return "later";
  return t.due < today ? "late" : t.due === today ? "today" : "later";
}
export const TASK_STATES = { late: "متأخرة", today: "اليوم", later: "قادمة", done: "منجزة" };

// every open task of every client, late first
export function allTasks(clients, today = ksaToday()) {
  const out = [];
  for (const c of clients || []) for (const t of c.tasks || []) out.push({ ...t, clientId: c.id, clientName: c.brand || c.name, state: taskState(t, today) });
  const order = { late: 0, today: 1, later: 2, done: 3 };
  return out.sort((a, b) => order[a.state] - order[b.state] || String(a.due || "9").localeCompare(String(b.due || "9")) || String(a.time).localeCompare(String(b.time)));
}
export function openTasks(c, today = ksaToday()) {
  const t = (c?.tasks || []).filter((x) => !x.done);
  return { n: t.length, late: t.filter((x) => taskState(x, today) === "late").length, next: t.map((x) => x.due).filter(Boolean).sort()[0] || "" };
}

// ---------------------------------------------------------------- activity
export function logActivity(c, kind, text, user, at = new Date().toISOString()) {
  const a = { id: rid(), at, kind, text: String(text || "").trim(), by: user?.name || "" };
  return { ...c, activity: [a, ...(c.activity || [])].slice(0, MAX_ACTIVITY), lastContact: ["call", "whatsapp", "email", "meeting"].includes(kind) ? at.slice(0, 10) : c.lastContact };
}

export function setStage(c, stage, user) {
  if ((c.stage || "lead") === stage) return c;
  const from = stageOf(c.stage || "lead").label, to = stageOf(stage).label;
  return { ...logActivity(c, "stage", `${from} ← ${to}`, user), stage, stageAt: ksaToday() };
}

// the timeline: what the team wrote, plus what the documents say happened
export function timeline(c, rel) {
  const ev = (c.activity || []).map((a) => ({ ...a, date: a.at, own: true }));
  const add = (date, kind, text, link) => date && ev.push({ id: kind + link + date + text, date, kind, text, link, own: false });
  for (const q of rel.quotes) {
    add(q.createdAt, "quote", `عرض سعر ${q.data?.quote_no || ""}`.trim(), `/quote/${q.id}`);
    for (const h of q.history || []) if (h.status && h.status !== "draft") add(h.at, "quote", `العرض ${q.data?.quote_no || ""}: ${({ sent: "أرسل", approved: "اعتمد", rejected: "رفض", expired: "انتهى" })[h.status] || h.status}`, `/quote/${q.id}`);
  }
  for (const i of liveInvoices(rel.invoices)) {
    add(i.issueDate, "invoice", `فاتورة ${i.number} بمبلغ ${invoiceTotals(i).total.toLocaleString("en-US")} ر.س`, `/invoice/${i.id}`);
    for (const x of i.installments || []) if (x.paid && x.paidDate) add(x.paidDate, "pay", `دفعة على ${i.number}: ${Number(x.amount).toLocaleString("en-US")} ر.س`, `/invoice/${i.id}`);
  }
  for (const e of rel.entries) if (e.kind === "receipt") add(e.date, "pay", `سند قبض ${e.number}: ${r2(e.amount).toLocaleString("en-US")} ر.س`, `/entry/${e.id}`);
  for (const n of rel.ndas) {
    add(n.date, "nda", `اتفاقية عدم إفصاح ${n.number}`, `/nda/${n.id}`);
    if (n.sign?.client?.img) add(n.sign.client.date || n.updatedAt, "nda", `وقّع العميل اتفاقية ${n.number}`, `/nda/${n.id}`);
  }
  for (const a of c.appointments || []) add(a.date, "appt", `${a.type === "shoot" ? "موعد تصوير" : "موعد"}${a.place ? ` · ${a.place}` : ""}${a.done ? " (تم)" : ""}`, "");
  return ev.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
export const TIMELINE_ICONS = { quote: "📄", invoice: "🧾", pay: "💰", nda: "🔒", appt: "📅" };

// ---------------------------------------------------------------- filters
export function matches(c, f, extra = {}) {
  if (f.stage && f.stage !== "all" && (c.stage || "lead") !== f.stage) return false;
  if (f.type && c.type !== f.type) return false;
  if (f.source && c.source !== f.source) return false;
  if (f.tag && !(c.tags || []).includes(f.tag)) return false;
  if (f.owner && c.owner !== f.owner) return false;
  if (f.due && !(extra.balance > 0)) return false;
  if (f.late && !(extra.lateTasks > 0)) return false;
  if (f.q) {
    const q = f.q.trim().toLowerCase();
    const hay = [c.name, c.brand, c.phone, c.email, c.contact, c.city, c.code, c.notes, c.clientNotes, ...(c.tags || []), ...(c.aliases || []), ...(c.contacts || []).flatMap((p) => [p.name, p.phone, p.email])]
      .filter(Boolean).join(" ").toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}
export const allTagsOf = (clients) => [...new Set((clients || []).flatMap((c) => c.tags || []))].sort((a, b) => a.localeCompare(b, "ar"));

// ---------------------------------------------------------------- import / export
// Columns of the Excel / CSV file. Import accepts the Arabic header or the key.
export const IO_COLUMNS = [
  { key: "name", label: "الاسم" },
  { key: "brand", label: "اسم البراند" },
  { key: "phone", label: "الجوال" },
  { key: "email", label: "البريد" },
  { key: "contact", label: "الشخص المسؤول" },
  { key: "city", label: "المدينة" },
  { key: "location", label: "الموقع" },
  { key: "type", label: "التصنيف" },
  { key: "sector", label: "القطاع" },
  { key: "stage", label: "المرحلة" },
  { key: "source", label: "المصدر" },
  { key: "tags", label: "الوسوم" },
  { key: "owner", label: "المسؤول في الفريق" },
  { key: "value", label: "القيمة المتوقعة" },
  { key: "website", label: "الروابط" },
  { key: "vat", label: "الرقم الضريبي" },
  { key: "cr", label: "السجل التجاري" },
  { key: "code", label: "رمز العميل" },
  { key: "notes", label: "ملاحظات" },
];

// lists stored as ids are written with their Arabic labels and read back
// from either
const byLabel = (list, v) => {
  const s = String(v || "").trim();
  return list.find((x) => x.id === s || x.label === s || x.short === s)?.id || "";
};

export function toRow(c, lists) {
  const o = {};
  for (const col of IO_COLUMNS) {
    let v = c[col.key];
    if (col.key === "tags") v = (c.tags || []).join("، ");
    else if (col.key === "stage") v = stageOf(c.stage || "lead").label;
    else if (col.key === "source") v = c.source ? sourceLabel(c.source) : "";
    else if (col.key === "type") v = lists.types.find((x) => x.id === c.type)?.label || "";
    else if (col.key === "sector") v = lists.sectors.find((x) => x.id === c.sector)?.label || "";
    else if (col.key === "notes") v = c.notes || c.clientNotes || "";
    o[col.key] = v ?? "";
  }
  return o;
}

// rows: first row is the header. Returns [{...fields}] for rows with a name.
export function fromRows(rows, lists) {
  if (!rows?.length) return [];
  const head = rows[0].map((h) => String(h || "").trim());
  const map = head.map((h) => IO_COLUMNS.find((c) => c.label === h || c.key === h)?.key);
  const out = [];
  for (const r of rows.slice(1)) {
    const o = {};
    r.forEach((v, i) => { const k = map[i]; if (k && String(v ?? "").trim()) o[k] = String(v).trim(); });
    if (!o.name) continue;
    if (o.tags) o.tags = parseTags(o.tags);
    if (o.stage) o.stage = byLabel(ALL_STAGES, o.stage) || "lead";
    if (o.source) o.source = byLabel(SOURCES, o.source) || "other";
    if (o.type) o.type = byLabel(lists.types, o.type);
    if (o.sector) o.sector = byLabel(lists.sectors, o.sector);
    if (o.value) o.value = String(o.value).replace(/[^\d.]/g, "");
    out.push(o);
  }
  return out;
}

// merge imported rows into the existing clients by name: filled cells win,
// tags are added, nothing else is removed
export function mergeImport(existing, rows) {
  const out = [];
  for (const o of rows) {
    const old = (existing || []).find((x) => normName(x.name) === normName(o.name));
    const next = { ...(old || { stage: "lead" }) };
    for (const [k, v] of Object.entries(o)) {
      if (k === "tags") next.tags = [...new Set([...(old?.tags || []), ...v])];
      else next[k] = v;
    }
    out.push({ client: next, isNew: !old });
  }
  return out;
}
