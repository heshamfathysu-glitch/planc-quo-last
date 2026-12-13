// العملاء: the client management system. One list with search and filters,
// a stages board, every follow-up task, and the appointments calendar.
// Balances come from the accounts section, so nothing is typed twice.
import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import Calendar from "./Calendar.jsx";
import { Photographers } from "./ClientFile.jsx";
import { useAuth } from "../auth.jsx";
import { put, useCollection } from "../lib/store.js";
import { CLIENT_TYPES, SECTORS } from "../data/catalog.js";
import { allAppointments, upcoming, todayIso, arDate, apptLabel, photographerList } from "../lib/clients.js";
import {
  STAGES, LOST, ALL_STAGES, stageOf, SOURCES, sourceLabel, relatedOf, ledgerOf, moneyOf, openTasks, allTasks,
  TASK_STATES, matches, allTagsOf, logActivity, setStage, IO_COLUMNS, toRow, fromRows, mergeImport, parseTags,
} from "../lib/crm.js";
import { waLink } from "../lib/accounts.js";
import { money2 } from "../lib/invoice.js";
import { xlsxBlob } from "../lib/xlsx.js";
import { readXlsx } from "../lib/xlsxRead.js";
import { saveFile } from "../lib/share.js";
import { toCSV, parseCSV, download, toast, Contact, Loading } from "../ui.jsx";

const TABS = [["list", "القائمة"], ["board", "لوحة المراحل"], ["tasks", "المهام والمتابعة"], ["calendar", "التقويم"]];
const LISTS = { types: CLIENT_TYPES, sectors: SECTORS };
const sar = (n) => `${money2(n)} ر.س`;

export default function Clients() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "list";
  const setTab = (t) => setParams(t === "list" ? {} : { tab: t }, { replace: true });
  const [clients] = useCollection("clients");
  const [quotes] = useCollection("quotes");
  const [invoices] = useCollection("invoices");
  const [ndas] = useCollection("ndas");
  const [entries] = useCollection("entries");
  const [photogs] = useCollection("photographers");
  const [showTeam, setShowTeam] = useState(false);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ q: "", stage: "all", type: "", source: "", tag: "", owner: "", due: false, late: false });
  const fileRef = useRef(null);

  const data = useMemo(() => ({ quotes: quotes || [], invoices: invoices || [], ndas: ndas || [], entries: entries || [] }), [quotes, invoices, ndas, entries]);
  // per client: its documents, its account and its tasks
  const rows = useMemo(() => (clients || []).map((c) => {
    const rel = relatedOf(c, data);
    const ledger = ledgerOf(c, data);
    const m = moneyOf(rel, ledger);
    const t = openTasks(c);
    const next = (c.appointments || []).filter((a) => a.date >= todayIso() && !a.done).sort((a, b) => a.date.localeCompare(b.date))[0];
    return { c, rel, m, t, next };
  }).sort((a, b) => (b.c.updatedAt || "").localeCompare(a.c.updatedAt || "")), [clients, data]);

  const shown = rows.filter((r) => matches(r.c, f, { balance: r.m.balance, lateTasks: r.t.late }));
  const tags = allTagsOf(clients);
  const owners = [...new Set((clients || []).map((c) => c.owner).filter(Boolean))];
  const active = rows.filter((r) => r.c.stage !== "lost");
  const kpi = {
    n: active.length,
    leads: active.filter((r) => ["lead", "quoted"].includes(r.c.stage || "lead")).length,
    open: active.reduce((s, r) => s + r.m.open + ((r.c.stage || "lead") === "lead" ? Number(r.c.value) || 0 : 0), 0),
    due: rows.reduce((s, r) => s + Math.max(0, r.m.balance), 0),
    late: rows.reduce((s, r) => s + r.t.late, 0),
    today: allTasks(clients).filter((t) => t.state === "today").length,
  };

  async function save(c, msg) {
    await put("clients", c, user);
    if (msg) toast(msg);
  }

  // ---- export / import
  const exportRows = () => shown.map((r) => ({ ...toRow(r.c, LISTS), balance: r.m.balance, approved: r.m.approved, invoiced: r.m.invoiced }));
  const exportCols = [...IO_COLUMNS, { key: "balance", label: "الرصيد المستحق" }, { key: "approved", label: "المعتمد من العروض" }, { key: "invoiced", label: "المفوتر" }];
  function exportXlsx() {
    const sheet = { name: "العملاء", cols: exportCols.map((c) => (["name", "brand", "notes", "location"].includes(c.key) ? 26 : 16)), rows: [exportCols.map((c) => c.label), ...exportRows().map((o) => exportCols.map((c) => (typeof o[c.key] === "number" ? o[c.key] : String(o[c.key] ?? ""))))] };
    saveFile(xlsxBlob([sheet]), `clients-${todayIso()}.xlsx`);
    toast("تم تصدير ملف Excel");
  }
  function exportCsv() { download(`clients-${todayIso()}.csv`, toCSV(exportRows(), exportCols)); toast("تم تصدير ملف CSV"); }
  function template() {
    saveFile(xlsxBlob([{ name: "العملاء", cols: IO_COLUMNS.map(() => 18), rows: [IO_COLUMNS.map((c) => c.label), ["مقهى المثال", "Example Café", "0500000000", "hello@example.com", "أحمد", "الرياض", "حي الملقا", "عميل مباشر", "كافيه", "عميل محتمل", "إنستقرام", "رمضان، VIP", "هشام", "8000", "", "", "", "", "يريد 8 ريلز شهريا"]] }]), "clients-template.xlsx");
  }
  async function importFile(file) {
    let raw;
    try {
      raw = /\.xlsx$/i.test(file.name) ? await readXlsx(await file.arrayBuffer()) : parseCSV(await file.text());
    } catch {
      return toast("تعذرت قراءة الملف. استخدم ملف Excel (.xlsx) أو CSV من نموذج الاستيراد.", "error");
    }
    const list = mergeImport(clients || [], fromRows(raw, LISTS));
    if (!list.length) return toast("لم يُستورد شيء: تأكد أن الصف الأول فيه عمود «الاسم»", "error");
    for (const x of list) await put("clients", x.isNew ? logActivity(x.client, "note", "أضيف من ملف استيراد", user) : x.client, user);
    const added = list.filter((x) => x.isNew).length;
    toast(`تم الاستيراد: ${added} عميل جديد و${list.length - added} تحديث`);
  }

  const loading = clients === null;
  return (
    <div className="crm">
      <div className="page-head">
        <div>
          <h1>العملاء</h1>
          <div className="sub">ملف كل عميل: مراحله وعروضه وفواتيره وحسابه ومهام متابعته في مكان واحد.</div>
        </div>
        <div className="row">
          <button className="lq sm" onClick={() => fileRef.current.click()}>استيراد Excel / CSV</button>
          <button className="lq sm" onClick={exportXlsx}>تصدير Excel</button>
          <button className="lq sm" onClick={exportCsv}>CSV</button>
          <button className="lq sm" onClick={template}>نموذج الاستيراد</button>
          <button className="lq sm" onClick={() => setShowTeam((s) => !s)}>المصورون</button>
          <button className="lq primary sm" onClick={() => setAdding((a) => !a)}>+ عميل جديد</button>
          <input ref={fileRef} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => { const x = e.target.files[0]; e.target.value = ""; if (x) importFile(x); }} />
        </div>
      </div>

      {showTeam && <section className="card" style={{ marginBottom: 16 }}><Photographers team={photographerList(photogs)} user={user} /></section>}
      {adding && <NewClient user={user} clients={clients} onDone={(id) => { setAdding(false); if (id) nav(`/client/${id}`); }} />}

      <div className="grid g4 crm-kpis" style={{ marginBottom: 16 }}>
        <div className="card stat"><span>العملاء النشطون</span><b>{kpi.n}</b><span>منهم {kpi.leads} في مرحلة البيع</span></div>
        <div className="card stat"><span>فرص مفتوحة</span><b>{money2(kpi.open)}</b><span>عروض مرسلة + قيمة متوقعة</span></div>
        <div className="card stat"><span>المستحق على العملاء</span><b>{money2(kpi.due)}</b><span>من الحسابات مباشرة</span></div>
        <button className="card stat tile-btn" onClick={() => setTab("tasks")}><span>مهام المتابعة</span><b className={kpi.late ? "due" : ""}>{kpi.late} متأخرة</b><span>{kpi.today} مهمة اليوم</span></button>
      </div>

      <div className="tabs" role="tablist" style={{ marginBottom: 14 }}>
        {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={`tab${tab === id ? " on" : ""}`} onClick={() => setTab(id)}>{label}</button>)}
      </div>

      {(tab === "list" || tab === "board") && (
        <div className="crm-filters row">
          <input className="in search" type="search" aria-label="بحث في العملاء" placeholder="بحث بالاسم، الجوال، الوسم..." value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
          {tab === "list" && (
            <select className="in auto" aria-label="المرحلة" value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}>
              <option value="all">كل المراحل</option>
              {ALL_STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          )}
          <select className="in auto" aria-label="التصنيف" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            <option value="">كل التصنيفات</option>
            {CLIENT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <select className="in auto" aria-label="المصدر" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>
            <option value="">كل المصادر</option>
            {SOURCES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          {!!tags.length && (
            <select className="in auto" aria-label="الوسم" value={f.tag} onChange={(e) => setF({ ...f, tag: e.target.value })}>
              <option value="">كل الوسوم</option>
              {tags.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          )}
          {!!owners.length && (
            <select className="in auto" aria-label="المسؤول" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })}>
              <option value="">كل المسؤولين</option>
              {owners.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          )}
          <label className="check"><input type="checkbox" checked={f.due} onChange={(e) => setF({ ...f, due: e.target.checked })} />عليه رصيد</label>
          <label className="check"><input type="checkbox" checked={f.late} onChange={(e) => setF({ ...f, late: e.target.checked })} />مهام متأخرة</label>
        </div>
      )}

      {loading ? <Loading /> : (
        <>
          {tab === "list" && <List rows={shown} total={rows.length} />}
          {tab === "board" && <Board rows={shown} onMove={(c, s) => save(setStage(c, s, user), `نُقل إلى: ${stageOf(s).label}`)} />}
          {tab === "tasks" && <Tasks clients={clients} onToggle={(c, t) => {
            const done = !t.done;
            let next = { ...c, tasks: (c.tasks || []).map((x) => (x.id === t.id ? { ...x, done, doneAt: done ? todayIso() : "" } : x)) };
            if (done) next = logActivity(next, "task", `أُنجزت المهمة: ${t.title}`, user);
            save(next, done ? "تم إنجاز المهمة" : "أعيدت المهمة مفتوحة");
          }} />}
          {tab === "calendar" && <Agenda clients={clients} />}
        </>
      )}
    </div>
  );
}

// ---- a new client: the few fields that matter first; the rest in its file
function NewClient({ user, clients, onDone }) {
  const [c, setC] = useState({ name: "", brand: "", phone: "", source: "", stage: "lead", type: "direct", tags: "" });
  async function submit(e) {
    e.preventDefault();
    const name = c.name.trim();
    if (!name) return;
    const dup = (clients || []).find((x) => (x.name || "").trim() === name);
    if (dup) { toast("هذا العميل موجود مسبقا، فتحت ملفه"); return onDone(dup.id); }
    const doc = logActivity({ ...c, name, tags: parseTags(c.tags), stageAt: todayIso(), owner: user.name }, "note", "أضيف العميل", user);
    const r = await put("clients", doc, user);
    if (r) { toast("تمت إضافة العميل"); onDone(r.id); }
  }
  return (
    <form className="card grid g3" style={{ marginBottom: 16 }} onSubmit={submit}>
      <h2 style={{ gridColumn: "1 / -1", fontSize: 16 }}>عميل جديد</h2>
      <label className="f">الاسم<input className="in" required autoFocus value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} placeholder="كما يُكتب في الفاتورة" /></label>
      <label className="f">اسم البراند<input className="in" value={c.brand} onChange={(e) => setC({ ...c, brand: e.target.value })} /></label>
      <label className="f">الجوال<input className="in" dir="ltr" type="tel" inputMode="tel" value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} placeholder="05xxxxxxxx" /></label>
      <label className="f">المصدر
        <select className="in" value={c.source} onChange={(e) => setC({ ...c, source: e.target.value })}>
          <option value="">—</option>
          {SOURCES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      <label className="f">المرحلة
        <select className="in" value={c.stage} onChange={(e) => setC({ ...c, stage: e.target.value })}>
          {ALL_STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      <label className="f">الوسوم<input className="in" value={c.tags} onChange={(e) => setC({ ...c, tags: e.target.value })} placeholder="مفصولة بفاصلة: VIP، رمضان" /></label>
      <div className="row" style={{ gridColumn: "1 / -1" }}>
        <button className="lq primary">إضافة وفتح الملف</button>
        <button type="button" className="lq" onClick={() => onDone(null)}>إلغاء</button>
      </div>
    </form>
  );
}

function StageBadge({ id }) {
  const s = stageOf(id || "lead");
  return <span className={`badge stg stg-${s.id}`}>{s.label}</span>;
}

// ---- the list
function List({ rows, total }) {
  if (!rows.length) return <div className="card empty">{total ? "لا يوجد عملاء بهذه الفلاتر." : "لا يوجد عملاء بعد. اضغط «+ عميل جديد» أو استورد ملف Excel."}</div>;
  return (
    <div className="card tablewrap">
      <table className="t cards">
        <thead><tr><th>العميل</th><th>المرحلة</th><th>التواصل</th><th>المصدر</th><th>الرصيد</th><th>المتابعة</th><th>الموعد القادم</th></tr></thead>
        <tbody>
          {rows.map(({ c, m, t, next }) => (
            <tr key={c.id}>
              <td className="lead">
                <Link to={`/client/${c.id}`}><b>{c.brand || c.name}</b></Link>
                {c.brand && c.name && c.brand !== c.name && <div className="sub">{c.name}</div>}
                {!!(c.tags || []).length && <div className="chips sm">{c.tags.map((x) => <span key={x} className="chip">{x}</span>)}</div>}
              </td>
              <td data-label="المرحلة"><StageBadge id={c.stage} /></td>
              <td data-label="التواصل">
                <Contact phone={c.phone} email={c.email} />
                {c.phone && <a className="wa-link" href={waLink(c.phone, `السلام عليكم ${c.contact || c.name}،`)} target="_blank" rel="noreferrer" aria-label="واتساب">واتساب</a>}
              </td>
              <td className="sub" data-label="المصدر">{sourceLabel(c.source)}</td>
              <td data-label="الرصيد">{m.balance > 0 ? <b className={m.overdue > 0 ? "due" : ""}>{sar(m.balance)}</b> : <span className="sub">—</span>}</td>
              <td data-label="المتابعة">{t.n ? <span className={`badge ${t.late ? "st-rejected" : "st-sent"}`}>{t.n} مهمة{t.late ? ` · ${t.late} متأخرة` : ""}</span> : <span className="sub">—</span>}</td>
              <td className="sub" data-label="الموعد القادم">{next ? `${apptLabel(next.type)} · ${arDate(next.date)}` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---- the stages board: drag a card, or use the arrows
function Board({ rows, onMove }) {
  const [over, setOver] = useState("");
  const cols = [...STAGES, LOST];
  const drop = (e, s) => {
    e.preventDefault();
    setOver("");
    const id = e.dataTransfer.getData("text/plain");
    const r = rows.find((x) => x.c.id === id);
    if (r && (r.c.stage || "lead") !== s) onMove(r.c, s);
  };
  return (
    <div className="crm-board" role="list">
      {cols.map((s, i) => {
        const list = rows.filter((r) => (r.c.stage || "lead") === s.id);
        const sum = list.reduce((t, r) => t + (r.m.approved || r.m.open || Number(r.c.value) || 0), 0);
        return (
          <section key={s.id} className={`crm-col${over === s.id ? " over" : ""}${s.id === "lost" ? " lost" : ""}`} role="listitem"
            onDragOver={(e) => { e.preventDefault(); setOver(s.id); }} onDragLeave={() => setOver("")} onDrop={(e) => drop(e, s.id)}>
            <header><b>{s.label}</b><span className="sub">{list.length}{sum ? ` · ${money2(sum)}` : ""}</span></header>
            {list.map(({ c, m, t }) => (
              <article key={c.id} className="crm-card" draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", c.id)}>
                <Link to={`/client/${c.id}`}><b>{c.brand || c.name}</b></Link>
                <div className="sub">{[sourceLabel(c.source) !== "—" && sourceLabel(c.source), c.owner].filter(Boolean).join(" · ")}</div>
                <div className="crm-card-nums">
                  {!!(m.approved || m.open || c.value) && <span>{money2(m.approved || m.open || Number(c.value))} ر.س</span>}
                  {m.balance > 0 && <span className="due">مستحق {money2(m.balance)}</span>}
                  {!!t.n && <span className={t.late ? "due" : "sub"}>✓ {t.n}{t.late ? " متأخرة" : ""}</span>}
                </div>
                <div className="crm-card-move">
                  {s.id !== "lost" && i > 0 && <button className="lq sm" aria-label={`إلى ${cols[i - 1].label}`} title={cols[i - 1].label} onClick={() => onMove(c, cols[i - 1].id)}>→</button>}
                  {s.id !== "lost" && i < STAGES.length - 1 && <button className="lq sm" aria-label={`إلى ${cols[i + 1].label}`} title={cols[i + 1].label} onClick={() => onMove(c, cols[i + 1].id)}>←</button>}
                  {s.id === "lost" && <button className="lq sm" onClick={() => onMove(c, "lead")}>إعادة فتح</button>}
                </div>
              </article>
            ))}
            {!list.length && <div className="sub crm-empty">اسحب عميلا إلى هنا</div>}
          </section>
        );
      })}
    </div>
  );
}

// ---- every client's follow-up tasks
function Tasks({ clients, onToggle }) {
  const [show, setShow] = useState("open");
  const all = allTasks(clients);
  const list = all.filter((t) => (show === "open" ? t.state !== "done" : show === t.state));
  const count = (s) => all.filter((t) => t.state === s).length;
  return (
    <>
      <div className="tabs" style={{ marginBottom: 12 }}>
        <button className={`tab${show === "open" ? " on" : ""}`} onClick={() => setShow("open")}>المفتوحة ({all.length - count("done")})</button>
        {["late", "today", "later", "done"].map((s) => <button key={s} className={`tab${show === s ? " on" : ""}`} onClick={() => setShow(s)}>{TASK_STATES[s]} ({count(s)})</button>)}
      </div>
      {!list.length ? <div className="card empty">لا توجد مهام هنا. أضف مهام المتابعة من ملف العميل.</div> : (
        <ul className="card cf-list tasks">
          {list.map((t) => {
            const c = clients.find((x) => x.id === t.clientId);
            return (
              <li key={t.clientId + t.id} className={t.done ? "done" : undefined}>
                <input type="checkbox" aria-label="تمت" checked={!!t.done} onChange={() => onToggle(c, t)} />
                <div className="grow">
                  <b>{t.title}</b>
                  <div className="sub">{[t.clientName, t.owner && `المسؤول: ${t.owner}`, t.note].filter(Boolean).join(" · ")}</div>
                </div>
                <span className={`badge ${t.state === "late" ? "st-rejected" : t.state === "today" ? "st-expired" : t.state === "done" ? "st-approved" : "st-sent"}`}>
                  {t.due ? arDate(t.due) : "بدون تاريخ"}{t.time && <> · <bdi dir="ltr">{t.time}</bdi></>}
                </span>
                <Link className="lq sm" to={`/client/${t.clientId}?tab=tasks`}>الملف</Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

// every client's appointments on one calendar, and the next 30 days as a list
function Agenda({ clients }) {
  const nav = useNavigate();
  const [day, setDay] = useState(todayIso());
  const all = allAppointments(clients);
  const next = upcoming(clients, todayIso(), 30);
  const onDay = all.filter((a) => a.date === day);
  const list = day === todayIso() ? next : onDay;
  return (
    <section className="card agenda">
      <Calendar appts={all} selected={day} onPick={setDay} />
      <div className="grow">
        <h2>{day === todayIso() ? "المواعيد القادمة (30 يوما)" : `مواعيد ${arDate(day)}`}</h2>
        {!list.length ? <div className="empty sm">لا توجد مواعيد.</div> : (
          <ul className="cf-list appts">
            {list.map((a) => (
              <li key={a.clientId + a.id} className={a.done ? "done" : undefined}>
                <span className={`badge ${a.type === "shoot" ? "t-shoot" : "t-meet"}`}>{apptLabel(a.type)}</span>
                <div className="grow">
                  <b>{arDate(a.date)}{a.time && <> · <bdi dir="ltr">{a.time}</bdi></>}</b>
                  <div className="sub">{[a.clientName, a.place, a.photographer && `المصور: ${a.photographer.name}`].filter(Boolean).join(" · ")}</div>
                </div>
                <button className="lq sm" onClick={() => nav(`/client/${a.clientId}?tab=appts`)}>الملف</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
