// One poller for the sheet's change log, shared by the bell in the top bar
// and the finance page. Checks every 30 s while the tab is visible.
import { call, getLink } from "./sheetSync.js";

const POLL_MS = 30000;
const SEEN_KEY = "planc:sheetSeen";
const NOTIFY_KEY = "planc:sheetNotify";

const state = { link: null, version: null, changes: [], error: "" };
const subs = new Set();
let timer = null;
let starting = null;

const emit = () => subs.forEach((fn) => fn({ ...state }));

export function subscribe(fn) {
  subs.add(fn);
  fn({ ...state });
  start();
  return () => {
    subs.delete(fn);
    if (!subs.size) { clearInterval(timer); timer = null; document.removeEventListener("visibilitychange", onVisible); }
  };
}

function onVisible() { if (!document.hidden) tick(); }

async function start() {
  if (timer || starting) return;
  starting = (async () => {
    state.link = await getLink().catch(() => null);
    if (!state.link) return;
    await tick();
    timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
  })().finally(() => { starting = null; });
}

// after the link is saved or changed: forget the old one and start again
export function reset() {
  clearInterval(timer); timer = null;
  document.removeEventListener("visibilitychange", onVisible);
  Object.assign(state, { link: null, version: null, changes: [], error: "" });
  if (subs.size) start();
}

// call after the site itself wrote to the sheet, so the change shows at once
export function refresh() { return tick(); }

async function tick() {
  if (!state.link || (typeof document !== "undefined" && document.hidden && state.version !== null)) return;
  try {
    const since = state.version === null ? 0 : state.version;
    const r = await call(state.link, "changes", { since });
    const fresh = r.changes.filter((c) => !state.changes.some((x) => x.id === c.id));
    if (state.version !== null && fresh.length) notify(fresh);
    state.changes = [...state.changes, ...fresh].sort((a, b) => b.id - a.id).slice(0, 80);
    state.version = r.version;
    state.error = "";
  } catch (e) {
    state.error = String(e?.message || e);
  }
  emit();
}

export function lastSeen() { return Number(localStorage.getItem(SEEN_KEY) || 0); }
export function markSeen(id) { localStorage.setItem(SEEN_KEY, String(id || 0)); emit(); }

export const browserNotify = {
  supported: () => typeof Notification !== "undefined",
  on: () => typeof Notification !== "undefined" && Notification.permission === "granted" && localStorage.getItem(NOTIFY_KEY) === "1",
  async enable() {
    if (typeof Notification === "undefined") return false;
    const p = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    localStorage.setItem(NOTIFY_KEY, p === "granted" ? "1" : "0");
    emit();
    return p === "granted";
  },
  disable() { localStorage.setItem(NOTIFY_KEY, "0"); emit(); },
};

export const SHEET_AR = {
  DASHBOARD: "لوحة الملف", INVOICES: "الفواتير", PAYMENTS: "الدفعات", EXPENSES: "المصروفات", CLIENTS: "العملاء",
  PROJECTS: "المشاريع", FREELANCERS: "المستقلون", "OWNER MONEY": "أموال المالك", EMPLOYEES: "الموظفون",
  ADVANCES: "السلف", "PAYROLL REGISTER": "الرواتب", SETTINGS: "الإعدادات", ALERTS: "التنبيهات", "DRAFT EXPENSES": "مصروفات مسودة",
};

// edits typed in the sheet (not the site's own writes) pop a browser notification
function notify(fresh) {
  const typed = fresh.filter((c) => c.source === "sheet");
  if (!typed.length || !browserNotify.on()) return;
  const sheets = [...new Set(typed.map((c) => SHEET_AR[c.sheet] || c.sheet))].join("، ");
  try {
    const n = new Notification("تحديث في ملف PLAN C المالي", { body: `${typed.length} تعديل في: ${sheets}`, tag: "planc-sheet", lang: "ar", dir: "rtl" });
    n.onclick = () => { window.focus(); location.hash = "#/finance"; n.close(); };
  } catch { /* some browsers only allow notifications from a service worker */ }
}
