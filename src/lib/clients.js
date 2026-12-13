// Client file helpers: appointments (meeting / shoot), photographers,
// sessions and payments. Pure functions so they can be tested in node.

export const APPT_TYPES = [
  { id: "meeting", label: "موعد" },
  { id: "shoot", label: "موعد تصوير" },
];
export const apptLabel = (t) => APPT_TYPES.find((x) => x.id === t)?.label || "موعد";

export const PAY_METHODS = [
  { id: "transfer", label: "تحويل بنكي" },
  { id: "cash", label: "نقدا" },
  { id: "card", label: "شبكة / بطاقة" },
  { id: "other", label: "أخرى" },
];
export const payLabel = (m) => PAY_METHODS.find((x) => x.id === m)?.label || "—";

// Hesham shoots by default. He is always in the list, even before anyone
// saves his details; saving them writes photographers/hesham.
export const DEFAULT_PHOTOGRAPHER = { id: "hesham", name: "هشام", phone: "", skills: "تصوير فوتوغرافي وفيديو" };
export function photographerList(saved) {
  const list = [...(saved || [])];
  if (!list.some((p) => p.id === DEFAULT_PHOTOGRAPHER.id)) list.unshift(DEFAULT_PHOTOGRAPHER);
  return list.sort((a, b) => (a.id === "hesham" ? -1 : b.id === "hesham" ? 1 : (a.name || "").localeCompare(b.name || "", "ar")));
}

const num = (v) => {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};

export function paymentTotals(client) {
  const agreed = num(client?.agreed);
  const paid = (client?.payments || []).reduce((s, p) => s + num(p.amount), 0);
  return { agreed, paid, remaining: Math.max(0, agreed - paid), over: Math.max(0, paid - agreed) };
}

const key = (a) => `${a.date || ""} ${a.time || ""}`;
export const sortAppts = (list) => [...(list || [])].sort((a, b) => key(a).localeCompare(key(b)));

// shoots in date order are the client's sessions: 1, 2, 3...
export function sessionsOf(client) {
  const shoots = sortAppts((client?.appointments || []).filter((a) => a.type === "shoot"));
  const planned = Math.max(num(client?.sessionsPlanned), 0);
  return {
    list: shoots.map((a, i) => ({ ...a, n: i + 1 })),
    planned,
    booked: shoots.length,
    done: shoots.filter((a) => a.done).length,
    left: planned ? Math.max(0, planned - shoots.length) : 0,
  };
}
export function sessionNo(client, apptId) {
  return sessionsOf(client).list.find((a) => a.id === apptId)?.n || 0;
}

// every appointment of every client, each with its client
export function allAppointments(clients) {
  const out = [];
  for (const c of clients || []) for (const a of c.appointments || []) out.push({ ...a, clientId: c.id, clientName: c.brand || c.name });
  return sortAppts(out);
}
export function upcoming(clients, today, days = 30) {
  const end = addDays(today, days);
  return allAppointments(clients).filter((a) => a.date >= today && a.date <= end && !a.done);
}

// dates as YYYY-MM-DD in local time
export const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const todayIso = () => isoDate(new Date());
export function addDays(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  return isoDate(new Date(y, m - 1, d + n));
}

// month grid that starts on Saturday (Saudi week): 6 rows x 7 days
export function monthGrid(year, month) {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 1) % 7; // Sat = 0
  const start = new Date(year, month, 1 - lead);
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    cells.push({ iso: isoDate(d), day: d.getDate(), inMonth: d.getMonth() === month });
  }
  return cells;
}
export const WEEK_DAYS = ["سبت", "أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة"];
export const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

export function arDate(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  const wd = WEEK_DAYS[(new Date(y, m - 1, d).getDay() + 1) % 7];
  return `${wd} ${d} ${MONTHS[m - 1]} ${y}`;
}

// a maps link from what was typed: a URL stays, an address becomes a search
export function mapsHref(loc) {
  const s = String(loc || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(s);
}

// files are kept in Firestore as data URLs, so each must stay under ~700 KB
export const MAX_FILE = 700 * 1024;
