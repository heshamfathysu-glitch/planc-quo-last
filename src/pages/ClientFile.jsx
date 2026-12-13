// One client's file in the client management system: stage, profile and
// contacts, follow-up tasks, an activity log, every document (quotes,
// invoices, NDAs, uploaded files), appointments and shoot sessions, and the
// client's account read straight from the accounts section.
// Every change saves right away.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { get, put, remove, list as listCol, getSetting, useCollection, newId } from "../lib/store.js";
import {
  APPT_TYPES, apptLabel, DEFAULT_PHOTOGRAPHER, photographerList,
  sessionsOf, sortAppts, todayIso, arDate, mapsHref, MAX_FILE,
} from "../lib/clients.js";
import {
  STAGES, LOST, stageOf, stageIndex, SOURCES, ACTIVITY_KINDS, activityKind, relatedOf, ledgerOf, moneyOf, suggestStage,
  newTask, taskState, TASK_STATES, logActivity, setStage, timeline, TIMELINE_ICONS, parseTags, namesOf,
} from "../lib/crm.js";
import { waLink, mailLink, statementMessage } from "../lib/accounts.js";
import { invoiceTotals, paymentSummary, invoiceStatusLabel, money2 } from "../lib/invoice.js";
import { newNda, statusOf as ndaStatus, statusInfo as ndaStatusInfo } from "../lib/nda.js";
import { createEntry } from "../lib/entryOps.js";
import { createInvoice } from "./Invoices.jsx";
import { CLIENT_TYPES, SECTORS } from "../data/catalog.js";
import { money, toast, ConfirmButton, Loading, Contact, StatusBadge } from "../ui.jsx";
import Calendar from "./Calendar.jsx";
import NotFound from "./NotFound.jsx";

const readAsDataURL = (file) => new Promise((ok, bad) => {
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = () => bad(r.error);
  r.readAsDataURL(file);
});
const sar = (n) => `${money2(n)} ر.س`;

const TABS = [
  ["profile", "البيانات"],
  ["tasks", "المهام والمتابعة"],
  ["activity", "سجل النشاط"],
  ["docs", "العروض والفواتير"],
  ["appts", "المواعيد والجلسات"],
  ["account", "الحساب"],
];

export default function ClientFile() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "profile";
  const setTab = (t) => setParams(t === "profile" ? {} : { tab: t }, { replace: true });
  const [c, setC] = useState(undefined);
  const [saved, setSaved] = useState("");
  const timer = useRef(null);
  const [quotes] = useCollection("quotes");
  const [invoices] = useCollection("invoices");
  const [ndas] = useCollection("ndas");
  const [entries] = useCollection("entries");
  const [clients] = useCollection("clients");

  useEffect(() => { get("clients", id).then(setC); }, [id]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const data = useMemo(() => ({ quotes: quotes || [], invoices: invoices || [], ndas: ndas || [], entries: entries || [] }), [quotes, invoices, ndas, entries]);
  const rel = useMemo(() => (c ? relatedOf(c, data) : null), [c, data]);
  const ledger = useMemo(() => (c ? ledgerOf(c, data) : null), [c, data]);

  if (c === undefined) return <Loading />;
  if (!c) return <NotFound text="هذا العميل غير موجود، ربما تم حذفه." />;

  const m = moneyOf(rel, ledger);
  const hint = suggestStage(c, rel, ledger);

  // text fields wait a moment before saving; lists save at once
  function save(next, now) {
    setC(next);
    setSaved("جار الحفظ...");
    clearTimeout(timer.current);
    const go = async () => {
      const r = await put("clients", next, user);
      setSaved(r ? "تم الحفظ" : "تعذر الحفظ");
    };
    if (now) go(); else timer.current = setTimeout(go, 600);
  }
  const moveTo = (s) => { save(setStage(c, s, user), true); toast(`المرحلة: ${stageOf(s).label}`); };
  const who = c.contact || c.name;

  return (
    <div className="client-file crm">
      <div className="page-head">
        <div>
          <Link to="/clients" className="sub">‹ العملاء</Link>
          <h1>{c.brand || c.name}</h1>
          <div className="sub">{[c.brand && c.name, stageOf(c.stage).label, c.owner && `المسؤول: ${c.owner}`].filter(Boolean).join(" · ")}</div>
        </div>
        <div className="row">
          <span className="sub" role="status">{saved}</span>
          <ConfirmButton onConfirm={async () => { await remove("clients", c.id); toast("تم حذف العميل"); nav("/clients"); }}>حذف العميل</ConfirmButton>
        </div>
      </div>

      <QuickActions c={c} user={user} who={who} ledger={ledger} save={save} />

      <section className="card crm-stages" aria-label="مرحلة العميل">
        <div className="stage-steps">
          {STAGES.map((s, i) => (
            <button key={s.id} className={`step${(c.stage || "lead") === s.id ? " on" : ""}${c.stage !== "lost" && i < stageIndex(c.stage) ? " past" : ""}`} onClick={() => moveTo(s.id)}>
              <i>{i + 1}</i>{s.label}
            </button>
          ))}
          <button className={`step lost${c.stage === "lost" ? " on" : ""}`} onClick={() => moveTo(c.stage === "lost" ? "lead" : "lost")}>{c.stage === "lost" ? "إعادة فتح" : LOST.label}</button>
        </div>
        {hint && (
          <div className="row hint">
            <span className="sub">المستندات تشير إلى مرحلة «{stageOf(hint).label}».</span>
            <button className="lq sm primary" onClick={() => moveTo(hint)}>نقل إليها</button>
          </div>
        )}
      </section>

      <Summary c={c} m={m} />

      <div className="tabs" role="tablist" style={{ margin: "16px 0" }}>
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`tab${tab === k ? " on" : ""}`} onClick={() => setTab(k)}>
            {label}{k === "tasks" && (c.tasks || []).some((t) => !t.done) ? ` (${(c.tasks || []).filter((t) => !t.done).length})` : ""}
          </button>
        ))}
      </div>

      {tab === "profile" && <Profile c={c} save={save} clients={clients} user={user} />}
      {tab === "tasks" && <TasksSection c={c} save={save} user={user} />}
      {tab === "activity" && <Activity c={c} rel={rel} save={save} user={user} />}
      {tab === "docs" && (
        <>
          <QuotesSection c={c} save={save} user={user} names={rel.names} />
          <InvoicesSection c={c} rel={rel} user={user} />
          <NdasSection c={c} rel={rel} user={user} />
        </>
      )}
      {tab === "appts" && <AppointmentsSection c={c} save={save} />}
      {tab === "account" && <AccountSection c={c} ledger={ledger} user={user} who={who} />}
    </div>
  );
}

function Summary({ c, m }) {
  const s = sessionsOf(c);
  const next = sortAppts(c.appointments).find((a) => a.date >= todayIso() && !a.done);
  const open = (c.tasks || []).filter((t) => !t.done);
  const late = open.filter((t) => taskState(t) === "late").length;
  return (
    <div className="cf-kpis">
      <div className="card kpi"><span className="sub">المستحق عليه</span><b className={`num${m.balance > 0 ? " due" : ""}`}>{sar(Math.max(0, m.balance))}</b>{m.overdue > 0 && <span className="sub due">متأخر {money2(m.overdue)}</span>}</div>
      <div className="card kpi"><span className="sub">المعتمد من العروض</span><b className="num">{sar(m.approved)}</b>{!!m.open && <span className="sub">عروض مرسلة {money2(m.open)}</span>}</div>
      <div className="card kpi"><span className="sub">المفوتر</span><b className="num">{sar(m.invoiced)}</b><span className="sub">المحصل <bdi className="num">{money2(m.paid)}</bdi></span></div>
      <div className="card kpi"><span className="sub">المتابعة</span><b>{open.length ? `${open.length} مهمة${late ? ` · ${late} متأخرة` : ""}` : "لا توجد مهام"}</b></div>
      <div className="card kpi"><span className="sub">الموعد القادم</span><b>{next ? `${apptLabel(next.type)} · ${arDate(next.date)}` : "لا يوجد"}</b>{(s.planned || s.booked) ? <span className="sub">جلسات {s.done} من {s.planned || s.booked}</span> : null}</div>
    </div>
  );
}

// ---------------------------------------------------------------- quick actions
function QuickActions({ c, user, who, ledger, save }) {
  const nav = useNavigate();
  const [busy, setBusy] = useState("");
  const run = (k, fn) => async () => {
    if (busy) return;
    setBusy(k);
    try { await fn(); } catch { toast("تعذر الإنشاء، حاول مرة أخرى", "error"); } finally { setBusy(""); }
  };
  const log = (kind, text) => save(logActivity(c, kind, text, user), true);

  const newQuote = run("q", async () => {
    const q = await put("quotes", {
      status: "draft", step: 0,
      answers: { preparer: user.name, issueDate: new Date().toISOString().slice(0, 10), validDays: 7, services: [], addressedTo: c.name, clientType: c.type || "", partyName: c.type === "direct" ? c.name : "", sector: c.sector || "" },
    }, user);
    save(logActivity({ ...c, quoteIds: [...(c.quoteIds || []), q.id] }, "note", "بدأ عرض سعر جديد", user), true);
    nav(`/new/${q.id}`);
  });
  const newInvoice = run("i", async () => {
    const seller = await getSetting("seller", null);
    const inv = await createInvoice(seller?.vat ? "standard" : "plain", user, {
      buyer: { name: c.name, vat: c.vat || "", cr: c.cr || "", building: c.building || "", street: c.street || "", district: c.district || "", city: c.city || "", postal: c.postal || "" },
    });
    nav(`/invoice/${inv.id}`);
  });
  const newNdaDoc = run("n", async () => {
    const [all, seller] = await Promise.all([listCol("ndas"), getSetting("seller", null)]);
    const n = newNda(all, seller, user);
    n.client = { ...n.client, name: c.name, cr: c.cr || "", email: c.email || "", phone: c.phone || "", address: [c.building, c.street, c.district, c.city, c.postal].filter(Boolean).join(" ") || c.location || "", rep: c.contact || "" };
    const r = await put("ndas", n, user);
    nav(`/nda/${r.id}`);
  });
  const receipt = run("r", async () => {
    const e = await createEntry("receipt", user, { partyType: "client", partyName: c.name });
    nav(`/entry/${e.id}`);
  });

  const hello = `السلام عليكم ${who}،\n`;
  return (
    <div className="crm-actions row">
      {c.phone && <a className="lq sm wa" href={waLink(c.phone, hello)} target="_blank" rel="noreferrer" onClick={() => log("whatsapp", "تواصل عبر واتساب")}>واتساب</a>}
      {c.phone && <a className="lq sm" href={`tel:${String(c.phone).split(/[,،/|\n]+/)[0].replace(/[^\d+]/g, "")}`} onClick={() => log("call", "اتصال هاتفي")}>اتصال</a>}
      {c.email && <a className="lq sm" href={mailLink(c.email, "PLAN C", hello)} onClick={() => log("email", "رسالة بريد")}>بريد</a>}
      {ledger.balance > 0 && c.phone && (
        <a className="lq sm" href={waLink(c.phone, statementMessage("client", c.name, { closing: ledger.balance }))} target="_blank" rel="noreferrer" onClick={() => log("whatsapp", `تذكير بالرصيد ${money2(ledger.balance)} ر.س`)}>تذكير بالرصيد</a>
      )}
      <span className="spacer" />
      <button className="lq sm" disabled={!!busy} onClick={newQuote}>{busy === "q" ? "..." : "+ عرض سعر"}</button>
      <button className="lq sm" disabled={!!busy} onClick={newInvoice}>{busy === "i" ? "..." : "+ فاتورة"}</button>
      <button className="lq sm" disabled={!!busy} onClick={newNdaDoc}>{busy === "n" ? "..." : "+ اتفاقية NDA"}</button>
      <button className="lq sm" disabled={!!busy} onClick={receipt}>{busy === "r" ? "..." : "+ سند قبض"}</button>
    </div>
  );
}

// ---------------------------------------------------------------- profile
function Profile({ c, save, clients, user }) {
  const set = (k) => (e) => save({ ...c, [k]: e.target.value });
  const owners = [...new Set([user.name, ...(clients || []).map((x) => x.owner)].filter(Boolean))];
  const [tag, setTag] = useState("");
  const [alias, setAlias] = useState("");
  const addTags = () => { const t = parseTags(tag); if (t.length) save({ ...c, tags: [...new Set([...(c.tags || []), ...t])] }, true); setTag(""); };
  const addAlias = () => { const a = alias.trim(); if (a && !namesOf(c).includes(a)) save({ ...c, aliases: [...(c.aliases || []), a] }, true); setAlias(""); };
  const contacts = c.contacts || [];
  const setContact = (i, k, v) => save({ ...c, contacts: contacts.map((p, j) => (j === i ? { ...p, [k]: v } : p)) });
  const input = (k, label, o = {}) => (
    <label className={`f${o.wide ? " wide" : ""}`}>{label}
      <input className="in" dir={o.ltr ? "ltr" : undefined} type={o.type || "text"} inputMode={o.mode} value={c[k] || ""} onChange={set(k)} placeholder={o.ph} required={k === "name"} />
    </label>
  );
  const select = (k, label, list) => (
    <label className="f">{label}
      <select className="in" value={c[k] || ""} onChange={(e) => save({ ...c, [k]: e.target.value }, true)}>
        <option value="">—</option>
        {list.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </label>
  );
  return (
    <>
      <section className="card grid g3 cf-sec">
        <h2>بيانات العميل</h2>
        {input("name", "الاسم (كما في الفاتورة)")}
        {input("brand", "اسم البراند")}
        {input("contact", "الشخص المسؤول")}
        {input("phone", "الجوال", { ltr: true, type: "tel", mode: "tel" })}
        {input("email", "البريد", { ltr: true, type: "email" })}
        {input("city", "المدينة")}
        {select("type", "التصنيف", CLIENT_TYPES)}
        {select("sector", "القطاع", SECTORS)}
        {select("source", "مصدر العميل", SOURCES)}
        <label className="f">المسؤول في الفريق
          <input className="in" list="crm-owners" value={c.owner || ""} onChange={set("owner")} />
          <datalist id="crm-owners">{owners.map((o) => <option key={o} value={o} />)}</datalist>
        </label>
        <label className="f">القيمة المتوقعة (ر.س)<input className="in num" dir="ltr" inputMode="decimal" value={c.value || ""} onChange={(e) => save({ ...c, value: e.target.value.replace(/[^\d.]/g, "") })} /></label>
        {input("code", "رمز العميل (لرقم العرض)", { ltr: true })}
        <label className="f wide">الموقع (عنوان أو رابط خرائط)
          <span className="row nowrap">
            <input className="in" value={c.location || ""} onChange={set("location")} placeholder="الرياض، حي الملقا أو رابط Google Maps" />
            {c.location && <a className="lq sm" href={mapsHref(c.location)} target="_blank" rel="noreferrer">فتح الخريطة</a>}
          </span>
        </label>
        {input("website", "الموقع الإلكتروني / الحسابات", { ltr: true, wide: true })}
      </section>

      <section className="card cf-sec">
        <h2>الوسوم</h2>
        <div className="chips">
          {(c.tags || []).map((t) => (
            <span key={t} className="chip">{t}<button type="button" aria-label={`حذف ${t}`} onClick={() => save({ ...c, tags: c.tags.filter((x) => x !== t) }, true)}>×</button></span>
          ))}
          {!(c.tags || []).length && <span className="sub">لا توجد وسوم.</span>}
        </div>
        <div className="row">
          <input className="in auto grow" value={tag} onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addTags())} placeholder="VIP، رمضان، مطاعم الرياض..." aria-label="وسم جديد" />
          <button type="button" className="lq sm" onClick={addTags}>+ وسم</button>
        </div>
      </section>

      <section className="card cf-sec">
        <div className="row"><h2>جهات الاتصال</h2><span className="spacer" /><button className="lq sm" onClick={() => save({ ...c, contacts: [...contacts, { id: newId(), name: "", role: "", phone: "", email: "" }] }, true)}>+ جهة اتصال</button></div>
        {!contacts.length ? <div className="empty sm">أضف المدير، المسوق، المحاسب... كل واحد برقمه.</div> : (
          <ul className="cf-list contacts">
            {contacts.map((p, i) => (
              <li key={p.id || i} className="grid g4">
                <input className="in" aria-label="الاسم" placeholder="الاسم" value={p.name || ""} onChange={(e) => setContact(i, "name", e.target.value)} />
                <input className="in" aria-label="الصفة" placeholder="الصفة: مدير التسويق" value={p.role || ""} onChange={(e) => setContact(i, "role", e.target.value)} />
                <input className="in" aria-label="الجوال" dir="ltr" type="tel" placeholder="05xxxxxxxx" value={p.phone || ""} onChange={(e) => setContact(i, "phone", e.target.value)} />
                <span className="row nowrap">
                  <input className="in" aria-label="البريد" dir="ltr" type="email" placeholder="email" value={p.email || ""} onChange={(e) => setContact(i, "email", e.target.value)} />
                  {p.phone && <a className="lq sm wa" href={waLink(p.phone, `السلام عليكم ${p.name || ""}،\n`)} target="_blank" rel="noreferrer">واتساب</a>}
                  <ConfirmButton className="lq sm danger" ask="تأكيد" onConfirm={() => save({ ...c, contacts: contacts.filter((_, j) => j !== i) }, true)}>حذف</ConfirmButton>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card grid g3 cf-sec">
        <h2>بيانات الفوترة</h2>
        {input("vat", "الرقم الضريبي", { ltr: true })}
        {input("cr", "السجل التجاري", { ltr: true })}
        {input("building", "رقم المبنى", { ltr: true })}
        {input("street", "الشارع")}
        {input("district", "الحي")}
        {input("postal", "الرمز البريدي", { ltr: true })}
        <div className="wide">
          <div className="sub" style={{ marginBottom: 6 }}>أسماء أخرى للعميل في الفواتير والسندات (حتى تجتمع حركاته في حساب واحد):</div>
          <div className="chips">
            {namesOf(c).map((n) => <span key={n} className="chip">{n}{(c.aliases || []).includes(n) && <button type="button" aria-label={`حذف ${n}`} onClick={() => save({ ...c, aliases: c.aliases.filter((x) => x !== n) }, true)}>×</button>}</span>)}
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <input className="in auto grow" value={alias} onChange={(e) => setAlias(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addAlias())} placeholder="مثال: شركة المثال التجارية" aria-label="اسم آخر" />
            <button type="button" className="lq sm" onClick={addAlias}>+ اسم</button>
          </div>
        </div>
      </section>

      <section className="card cf-sec">
        <h2>ملاحظات</h2>
        <textarea className="in" rows={4} value={c.clientNotes || c.notes || ""} onChange={set("clientNotes")} placeholder="أي تفاصيل أخرى عن العميل أو المشروع" />
      </section>
    </>
  );
}

// ---------------------------------------------------------------- tasks
const TASK_IDEAS = ["متابعة العرض المرسل", "إرسال عرض السعر", "تأكيد موعد التصوير", "تسليم المحتوى", "تحصيل الدفعة", "طلب تقييم / شهادة"];

function TasksSection({ c, save, user }) {
  const [edit, setEdit] = useState(null);
  const tasks = [...(c.tasks || [])].sort((a, b) => Number(!!a.done) - Number(!!b.done) || String(a.due || "9").localeCompare(String(b.due || "9")));
  function submit(e) {
    e.preventDefault();
    if (!edit.title.trim()) return;
    const isNew = !(c.tasks || []).some((t) => t.id === edit.id);
    const list = isNew ? [...(c.tasks || []), edit] : c.tasks.map((t) => (t.id === edit.id ? edit : t));
    let next = { ...c, tasks: list };
    if (isNew) next = logActivity(next, "task", `مهمة جديدة: ${edit.title}${edit.due ? ` (${edit.due})` : ""}`, user);
    save(next, true);
    setEdit(null);
    toast("تم حفظ المهمة");
  }
  function toggle(t) {
    const done = !t.done;
    let next = { ...c, tasks: c.tasks.map((x) => (x.id === t.id ? { ...x, done, doneAt: done ? todayIso() : "" } : x)) };
    if (done) next = logActivity(next, "task", `أُنجزت المهمة: ${t.title}`, user);
    save(next, true);
  }
  return (
    <section className="card cf-sec">
      <div className="row">
        <h2>المهام والمتابعة</h2>
        <span className="spacer" />
        <button className="lq sm primary" onClick={() => setEdit(newTask({ owner: c.owner || user.name }))}>+ مهمة</button>
      </div>
      {edit && (
        <form className="grid g4" onSubmit={submit}>
          <label className="f wide">المهمة
            <input className="in" list="task-ideas" required autoFocus value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} placeholder="متابعة العرض، تأكيد الموعد..." />
            <datalist id="task-ideas">{TASK_IDEAS.map((t) => <option key={t} value={t} />)}</datalist>
          </label>
          <label className="f">تاريخ الاستحقاق<input className="in" type="date" value={edit.due || ""} onChange={(e) => setEdit({ ...edit, due: e.target.value })} /></label>
          <label className="f">الوقت<input className="in" type="time" value={edit.time || ""} onChange={(e) => setEdit({ ...edit, time: e.target.value })} /></label>
          <label className="f">المسؤول<input className="in" value={edit.owner || ""} onChange={(e) => setEdit({ ...edit, owner: e.target.value })} /></label>
          <label className="f wide">ملاحظة<input className="in" value={edit.note || ""} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></label>
          <div className="row" style={{ gridColumn: "1 / -1" }}>
            <button className="lq primary sm">حفظ المهمة</button>
            <button type="button" className="lq sm" onClick={() => setEdit(null)}>إلغاء</button>
          </div>
        </form>
      )}
      {!tasks.length ? <div className="empty sm">لا توجد مهام. أضف تذكيرا بالمتابعة بتاريخ استحقاق، ويظهر في «المهام والمتابعة» بصفحة العملاء.</div> : (
        <ul className="cf-list tasks">
          {tasks.map((t) => {
            const st = taskState(t);
            return (
              <li key={t.id} className={t.done ? "done" : undefined}>
                <input type="checkbox" aria-label="تمت" checked={!!t.done} onChange={() => toggle(t)} />
                <div className="grow">
                  <b>{t.title}</b>
                  <div className="sub">{[t.owner && `المسؤول: ${t.owner}`, t.note, t.done && t.doneAt && `أُنجزت ${t.doneAt}`].filter(Boolean).join(" · ")}</div>
                </div>
                <span className={`badge ${st === "late" ? "st-rejected" : st === "today" ? "st-expired" : st === "done" ? "st-approved" : "st-sent"}`} title={TASK_STATES[st]}>
                  {t.due ? arDate(t.due) : "بدون تاريخ"}{t.time && <> · <bdi dir="ltr">{t.time}</bdi></>}
                </span>
                <button className="lq sm" onClick={() => setEdit({ ...t })}>تعديل</button>
                <ConfirmButton className="lq sm danger" ask="تأكيد" onConfirm={() => save({ ...c, tasks: c.tasks.filter((x) => x.id !== t.id) }, true)}>حذف</ConfirmButton>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- activity
function Activity({ c, rel, save, user }) {
  const [kind, setKind] = useState("note");
  const [text, setText] = useState("");
  const [mine, setMine] = useState(false);
  const all = timeline(c, rel).filter((e) => !mine || e.own);
  function add(e) {
    e.preventDefault();
    if (!text.trim()) return;
    save(logActivity(c, kind, text, user), true);
    setText("");
    toast("أضيف إلى السجل");
  }
  const manual = ACTIVITY_KINDS.filter((k) => !["stage", "task"].includes(k.id));
  return (
    <section className="card cf-sec">
      <h2>سجل النشاط</h2>
      <form className="row" onSubmit={add}>
        <div className="tabs">
          {manual.map((k) => <button type="button" key={k.id} className={`tab${kind === k.id ? " on" : ""}`} onClick={() => setKind(k.id)}>{k.ic} {k.label}</button>)}
        </div>
        <input className="in auto grow" value={text} onChange={(e) => setText(e.target.value)} placeholder={kind === "call" ? "ماذا قال العميل؟" : "اكتب ما حدث..."} aria-label="نص النشاط" />
        <button className="lq primary sm">إضافة</button>
      </form>
      <label className="check"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />ما كتبه الفريق فقط (بدون العروض والفواتير)</label>
      {!all.length ? <div className="empty sm">لا يوجد نشاط بعد.</div> : (
        <ol className="timeline">
          {all.map((e) => (
            <li key={e.id} className={e.own ? "own" : "doc"}>
              <span className="ic" aria-hidden="true">{e.own ? activityKind(e.kind).ic : TIMELINE_ICONS[e.kind] || "•"}</span>
              <div className="grow">
                {e.link ? <Link to={e.link}>{e.text}</Link> : <span>{e.text || activityKind(e.kind).label}</span>}
                <div className="sub"><bdi dir="ltr">{String(e.date).slice(0, 16).replace("T", " ")}</bdi>{e.by ? ` · ${e.by}` : ""}{e.own ? ` · ${activityKind(e.kind).label}` : ""}</div>
              </div>
              {e.own && <ConfirmButton className="lq sm danger" ask="تأكيد" onConfirm={() => save({ ...c, activity: (c.activity || []).filter((x) => x.id !== e.id) }, true)}>حذف</ConfirmButton>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- invoices and NDAs
function InvoicesSection({ rel }) {
  const list = [...rel.invoices].sort((a, b) => String(b.issueDate).localeCompare(String(a.issueDate)));
  return (
    <section className="card cf-sec">
      <h2>الفواتير</h2>
      {!list.length ? <div className="empty sm">لا توجد فواتير باسم العميل. «+ فاتورة» بالأعلى تنشئ فاتورة ببياناته.</div> : (
        <ul className="cf-list">
          {list.map((i) => {
            const T = invoiceTotals(i), P = paymentSummary(i, T);
            return (
              <li key={i.id}>
                <Link to={`/invoice/${i.id}`} dir="ltr">{i.number}</Link>
                <span className="sub">{[i.issueDate, i.subject].filter(Boolean).join(" · ")}</span>
                <span className={`badge ${i.status === "draft" ? "st-draft" : P.full ? "st-approved" : P.paid > 0 ? "st-sent" : "st-expired"}`}>{i.status === "draft" ? invoiceStatusLabel("draft") : P.full ? "مدفوعة" : P.paid > 0 ? "مدفوعة جزئيا" : "غير مدفوعة"}</span>
                <span className="spacer" />
                <b className="num">{sar(T.total)}</b>
                {!P.full && i.status !== "draft" && <span className="sub due">باقي {money2(P.remaining)}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function NdasSection({ rel }) {
  return (
    <section className="card cf-sec">
      <h2>اتفاقيات عدم الإفصاح</h2>
      {!rel.ndas.length ? <div className="empty sm">لا توجد اتفاقيات باسم العميل.</div> : (
        <ul className="cf-list">
          {rel.ndas.map((n) => {
            const s = ndaStatusInfo(ndaStatus(n));
            return (
              <li key={n.id}>
                <Link to={`/nda/${n.id}`} dir="ltr">{n.number}</Link>
                <span className="sub">{n.date}</span>
                <span className="spacer" />
                <span className={`badge ${s.cls || ""}`}>{s.label}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- account
function AccountSection({ c, ledger, user, who }) {
  const nav = useNavigate();
  const names = namesOf(c);
  const receipt = async () => { const e = await createEntry("receipt", user, { partyType: "client", partyName: c.name }); nav(`/entry/${e.id}`); };
  return (
    <section className="card cf-sec">
      <div className="row">
        <h2>حساب العميل</h2>
        <span className="spacer" />
        <button className="lq sm" onClick={receipt}>+ سند قبض</button>
        {names.map((n) => <Link key={n} className="lq sm" to={`/statement/client/${encodeURIComponent(n)}`}>كشف حساب{names.length > 1 ? `: ${n}` : ""} (PDF / Excel)</Link>)}
      </div>
      <div className="pay-totals">
        <span>عليه <b className="num">{sar(ledger.debit)}</b></span>
        <span>دفع <b className="num ok">{sar(ledger.credit)}</b></span>
        <span>{ledger.balance >= 0 ? "الرصيد المستحق" : "رصيد لصالحه"} <b className={`num${ledger.balance > 0 ? " due" : ""}`}>{sar(Math.abs(ledger.balance))}</b></span>
        {ledger.overdue > 0 && <span>متأخر <b className="num due">{sar(ledger.overdue)}</b></span>}
      </div>
      {!ledger.rows.length ? <div className="empty sm">لا توجد حركات. الفواتير الصادرة باسم «{who}» وسندات القبض تظهر هنا تلقائيا من الحسابات.</div> : (
        <div className="tablewrap">
          <table className="t cards">
            <thead><tr><th>التاريخ</th><th>المرجع</th><th>البيان</th><th>عليه</th><th>دفع</th><th>الرصيد</th></tr></thead>
            <tbody>
              {ledger.rows.map((r, i) => (
                <tr key={i}>
                  <td className="sub">{r.date}</td>
                  <td className="lead ltr-cell">{r.link ? <Link to={r.link}>{r.ref || "—"}</Link> : r.ref}</td>
                  <td data-label="البيان">{r.desc}</td>
                  <td data-label="عليه">{r.debit ? money2(r.debit) : "—"}</td>
                  <td data-label="دفع">{r.credit ? money2(r.credit) : "—"}</td>
                  <td data-label="الرصيد"><b>{money2(r.balance)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="sub" style={{ fontSize: 13 }}>هذا الحساب يُقرأ من قسم الحسابات مباشرة: الدفعات تُسجل على الفاتورة أو بسند قبض، ولا تُكتب هنا مرة ثانية.</p>
    </section>
  );
}

// ---------------------------------------------------------------- quotes
function QuotesSection({ c, save, user, names = [] }) {
  const [quotes] = useCollection("quotes");
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const ids = c.quoteIds || [];
  const ready = (quotes || []).filter((q) => q.data);
  const linked = ready.filter((q) => ids.includes(q.id) || names.includes(String(q.data?.client || "").trim().replace(/\s+/g, " ")));
  const sameName = [];
  // the file list lives on the client; each file's content is its own
  // clientFiles doc, read only when someone opens it
  const mine = c.files || [];
  const label = (q) => `${q.data?.quote_no || "بدون رقم"} · ${q.data?.client || ""}${q.total ? " · " + money(q.total) : ""}`;

  const link = (qid) => qid && !ids.includes(qid) && save({ ...c, quoteIds: [...ids, qid] }, true);
  const unlink = (qid) => save({ ...c, quoteIds: ids.filter((x) => x !== qid) }, true);

  async function upload(file) {
    if (file.size > MAX_FILE) return toast("الملف أكبر من 700 كيلوبايت. صغّر حجمه أو اربط العرض من التطبيق.", "error");
    setBusy(true);
    try {
      const data = await readAsDataURL(file);
      const meta = { id: newId(), name: file.name, type: file.type, size: file.size, at: todayIso() };
      const r = await put("clientFiles", { ...meta, clientId: c.id, data }, user);
      if (r) { save({ ...c, files: [...mine, meta] }, true); toast("تم إرفاق الملف"); }
    } finally { setBusy(false); }
  }
  async function open(f) {
    const d = await get("clientFiles", f.id);
    if (!d?.data) return toast("تعذر فتح الملف", "error");
    const blob = await (await fetch(d.data)).blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = f.name; a.target = "_blank";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  async function dropFile(f) {
    await remove("clientFiles", f.id);
    save({ ...c, files: mine.filter((x) => x.id !== f.id) }, true);
    toast("تم حذف الملف");
  }

  return (
    <section className="card cf-sec">
      <h2>عروض الأسعار والملفات</h2>
      <div className="row">
        <select className="in auto grow" aria-label="اختر عرض سعر من التطبيق" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">اختر عرض سعر من التطبيق...</option>
          {ready.filter((q) => !ids.includes(q.id)).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || "")).map((q) => <option key={q.id} value={q.id}>{label(q)}</option>)}
        </select>
        <button className="lq sm primary" disabled={!pick} onClick={() => { link(pick); setPick(""); }}>إرفاق العرض</button>
        <button className="lq sm" disabled={busy} onClick={() => fileRef.current.click()}>{busy ? "جار الرفع..." : "رفع ملف (PDF أو صورة)"}</button>
        <input ref={fileRef} type="file" accept="application/pdf,.pdf,image/*" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) upload(f); }} />
      </div>
      {!!sameName.length && (
        <div className="row hint">
          <span className="sub">عروض بنفس اسم العميل:</span>
          {sameName.map((q) => <button key={q.id} className="lq sm" onClick={() => link(q.id)}>+ {q.data?.quote_no || "عرض"}</button>)}
        </div>
      )}
      {!linked.length && !mine.length ? <div className="empty sm">لا توجد عروض مرفقة بعد.</div> : (
        <ul className="cf-list">
          {linked.map((q) => (
            <li key={q.id}>
              <Link to={`/quote/${q.id}`} dir="ltr">{q.data?.quote_no || "عرض"}</Link>
              <span className="sub">{q.data?.subtitle || q.data?.client}</span>
              <StatusBadge s={q.status} />
              <span className="spacer" />
              <b className="num">{q.total ? money(q.total) : "—"}</b>
              <button className="lq sm" onClick={() => unlink(q.id)}>إزالة</button>
            </li>
          ))}
          {mine.map((f) => (
            <li key={f.id}>
              <button type="button" className="linkish" onClick={() => open(f)}>{f.name}</button>
              <span className="sub">ملف مرفوع · {Math.round((f.size || 0) / 1024)} KB</span>
              <span className="spacer" />
              <ConfirmButton className="lq sm danger" ask="تأكيد" onConfirm={() => dropFile(f)}>حذف</ConfirmButton>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- appointments
const blankAppt = (date) => ({ type: "meeting", date: date || todayIso(), time: "", place: "", notes: "", photographerId: DEFAULT_PHOTOGRAPHER.id });

function AppointmentsSection({ c, save }) {
  const { user } = useAuth();
  const [saved] = useCollection("photographers");
  const team = photographerList(saved);
  const [edit, setEdit] = useState(null);
  const [day, setDay] = useState(todayIso());
  const [manage, setManage] = useState(false);
  const appts = sortAppts(c.appointments);
  const s = sessionsOf(c);

  function submit(e) {
    e.preventDefault();
    if (!edit.date) return;
    const a = { ...edit, id: edit.id || newId() };
    if (a.type === "shoot") {
      const p = team.find((x) => x.id === a.photographerId) || DEFAULT_PHOTOGRAPHER;
      a.photographer = { id: p.id, name: p.name, phone: p.phone || "", skills: p.skills || "" };
    } else { delete a.photographer; }
    const list = (c.appointments || []).filter((x) => x.id !== a.id);
    save({ ...c, appointments: [...list, a] }, true);
    setEdit(null);
    toast("تم حفظ الموعد");
  }
  const toggleDone = (a) => save({ ...c, appointments: (c.appointments || []).map((x) => (x.id === a.id ? { ...x, done: !x.done } : x)) }, true);
  const drop = (a) => save({ ...c, appointments: (c.appointments || []).filter((x) => x.id !== a.id) }, true);

  return (
    <section className="card cf-sec">
      <div className="row">
        <h2>المواعيد والجلسات</h2>
        <span className="spacer" />
        <button className="lq sm" onClick={() => setManage((m) => !m)}>{manage ? "إخفاء المصورين" : "المصورون"}</button>
        <button className="lq sm primary" onClick={() => setEdit(blankAppt(day))}>+ موعد جديد</button>
      </div>

      <div className="row">
        <label className="f inline">عدد جلسات التصوير المتفق عليها
          <input className="in auto num" type="number" min="0" inputMode="numeric" value={c.sessionsPlanned ?? ""} onChange={(e) => save({ ...c, sessionsPlanned: e.target.value })} style={{ width: 110 }} />
        </label>
        <span className="sub">محجوز {s.booked} · تم {s.done}{s.planned ? ` · باقي ${s.left} بدون موعد` : ""}</span>
      </div>

      {manage && <Photographers team={team} user={user} />}

      <div className="cf-cal">
        <Calendar appts={appts} selected={day} onPick={(d) => { setDay(d); setEdit((e) => (e ? { ...e, date: d } : blankAppt(d))); }} />

        <div className="cf-appts">
          {edit && (
            <form className="appt-form grid g2" onSubmit={submit}>
              <div className="tabs" style={{ gridColumn: "1 / -1" }}>
                {APPT_TYPES.map((t) => <button type="button" key={t.id} className={`tab${edit.type === t.id ? " on" : ""}`} onClick={() => setEdit({ ...edit, type: t.id })}>{t.label}</button>)}
              </div>
              <label className="f">التاريخ<input className="in" type="date" required value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} /></label>
              <label className="f">الوقت<input className="in" type="time" value={edit.time || ""} onChange={(e) => setEdit({ ...edit, time: e.target.value })} /></label>
              <label className="f wide">المكان<input className="in" value={edit.place || ""} onChange={(e) => setEdit({ ...edit, place: e.target.value })} placeholder={c.location || "مكتب PLAN C، موقع العميل..."} /></label>
              {edit.type === "shoot" && (
                <label className="f wide">المصور
                  <select className="in" value={edit.photographerId || DEFAULT_PHOTOGRAPHER.id} onChange={(e) => setEdit({ ...edit, photographerId: e.target.value })}>
                    {team.map((p) => <option key={p.id} value={p.id}>{p.name}{p.skills ? ` · ${p.skills}` : ""}</option>)}
                  </select>
                </label>
              )}
              <label className="f wide">ملاحظات<textarea className="in" rows={2} value={edit.notes || ""} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></label>
              <div className="row wide">
                <button className="lq primary">حفظ الموعد</button>
                <button type="button" className="lq" onClick={() => setEdit(null)}>إلغاء</button>
              </div>
            </form>
          )}

          {!appts.length ? <div className="empty sm">لا توجد مواعيد. اختر يوما من التقويم ثم "+ موعد جديد".</div> : (
            <ul className="cf-list appts">
              {appts.map((a) => {
                const n = s.list.find((x) => x.id === a.id)?.n;
                return (
                  <li key={a.id} className={[a.done && "done", a.date === day && "on"].filter(Boolean).join(" ") || undefined}>
                    <span className={`badge ${a.type === "shoot" ? "t-shoot" : "t-meet"}`}>{apptLabel(a.type)}{n ? ` · جلسة ${n}` : ""}</span>
                    <div className="grow">
                      <b>{arDate(a.date)}{a.time && <> · <bdi dir="ltr">{a.time}</bdi></>}</b>
                      <div className="sub">
                        {[a.place, a.photographer && `المصور: ${a.photographer.name}`, a.notes].filter(Boolean).join(" · ") || "—"}
                      </div>
                      {a.photographer?.phone && <div className="sub"><Contact phone={a.photographer.phone} /></div>}
                    </div>
                    <button className={`lq sm${a.done ? " picked" : ""}`} onClick={() => toggleDone(a)}>{a.done ? "✓ تم" : "تم؟"}</button>
                    <button className="lq sm" onClick={() => { setEdit({ ...blankAppt(), ...a, photographerId: a.photographer?.id || DEFAULT_PHOTOGRAPHER.id }); setDay(a.date); }}>تعديل</button>
                    <ConfirmButton className="lq sm danger" ask="تأكيد" onConfirm={() => drop(a)}>حذف</ConfirmButton>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

// photographers: name, phone, skills. Hesham is always there.
export function Photographers({ team, user }) {
  const [edit, setEdit] = useState(null);
  async function submit(e) {
    e.preventDefault();
    if (!edit.name?.trim()) return;
    const r = await put("photographers", edit, user);
    if (r) { toast("تم حفظ المصور"); setEdit(null); }
  }
  return (
    <div className="photogs">
      <div className="row">
        <b>المصورون</b>
        <span className="sub">هشام هو المصور الأساسي ويُختار تلقائيا لكل جلسة.</span>
        <span className="spacer" />
        <button type="button" className="lq sm" onClick={() => setEdit({ name: "", phone: "", skills: "" })}>+ مصور</button>
      </div>
      {edit && (
        <form className="grid g3" onSubmit={submit}>
          <label className="f">الاسم<input className="in" required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
          <label className="f">الجوال<input className="in" dir="ltr" type="tel" inputMode="tel" value={edit.phone || ""} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></label>
          <label className="f">المهارات<input className="in" value={edit.skills || ""} onChange={(e) => setEdit({ ...edit, skills: e.target.value })} placeholder="فوتوغرافي، فيديو، درون، منتجات..." /></label>
          <div className="row" style={{ gridColumn: "1 / -1" }}>
            <button className="lq primary sm">حفظ</button>
            <button type="button" className="lq sm" onClick={() => setEdit(null)}>إلغاء</button>
          </div>
        </form>
      )}
      <ul className="cf-list">
        {team.map((p) => (
          <li key={p.id}>
            <b>{p.name}</b>{p.id === DEFAULT_PHOTOGRAPHER.id && <span className="badge st-approved">أساسي</span>}
            <span className="sub">{p.skills || "—"}</span>
            {p.phone && <Contact phone={p.phone} />}
            <span className="spacer" />
            <button type="button" className="lq sm" onClick={() => setEdit({ ...p })}>تعديل</button>
            {p.id !== DEFAULT_PHOTOGRAPHER.id && <ConfirmButton className="lq sm danger" ask="تأكيد" onConfirm={() => remove("photographers", p.id).then(() => toast("تم حذف المصور"))}>حذف</ConfirmButton>}
          </li>
        ))}
      </ul>
    </div>
  );
}

