// One client's file: details, attached quotes, appointments (meeting or
// shoot) on a calendar, shoot sessions with their photographer, and payments.
// Every change saves right away.
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { get, put, remove, useCollection, newId } from "../lib/store.js";
import {
  APPT_TYPES, apptLabel, PAY_METHODS, payLabel, DEFAULT_PHOTOGRAPHER, photographerList,
  paymentTotals, sessionsOf, sortAppts, todayIso, arDate, mapsHref, MAX_FILE,
} from "../lib/clients.js";
import { money, toast, ConfirmButton, Loading, Contact, StatusBadge } from "../ui.jsx";
import Calendar from "./Calendar.jsx";
import NotFound from "./NotFound.jsx";

const readAsDataURL = (file) => new Promise((ok, bad) => {
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = () => bad(r.error);
  r.readAsDataURL(file);
});

export default function ClientFile() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [c, setC] = useState(undefined);
  const [saved, setSaved] = useState("");
  const timer = useRef(null);

  useEffect(() => { get("clients", id).then(setC); }, [id]);
  useEffect(() => () => clearTimeout(timer.current), []);

  if (c === undefined) return <Loading />;
  if (!c) return <NotFound text="هذا العميل غير موجود، ربما تم حذفه." />;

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
  const set = (k) => (e) => save({ ...c, [k]: e.target.value });

  return (
    <div className="client-file">
      <div className="page-head">
        <div>
          <Link to="/clients" className="sub">‹ العملاء</Link>
          <h1>{c.brand || c.name}</h1>
          {c.brand && c.name && <div className="sub">{c.name}</div>}
        </div>
        <div className="row">
          <span className="sub" role="status">{saved}</span>
          <ConfirmButton onConfirm={async () => { await remove("clients", c.id); toast("تم حذف العميل"); nav("/clients"); }}>حذف العميل</ConfirmButton>
        </div>
      </div>

      <Summary c={c} />

      <section className="card grid g2 cf-sec">
        <h2>بيانات العميل</h2>
        <label className="f">الاسم<input className="in" value={c.name || ""} onChange={set("name")} required /></label>
        <label className="f">الجوال<input className="in" dir="ltr" type="tel" inputMode="tel" value={c.phone || ""} onChange={set("phone")} /></label>
        <label className="f">اسم البراند<input className="in" value={c.brand || ""} onChange={set("brand")} /></label>
        <label className="f">الموقع (عنوان أو رابط خرائط)
          <span className="row nowrap">
            <input className="in" value={c.location || ""} onChange={set("location")} placeholder="الرياض، حي الملقا أو رابط Google Maps" />
            {c.location && <a className="lq sm" href={mapsHref(c.location)} target="_blank" rel="noreferrer">فتح الخريطة</a>}
          </span>
        </label>
        {c.phone && <div className="sub wide">للتواصل: <Contact phone={c.phone} /></div>}
      </section>

      <QuotesSection c={c} save={save} user={user} />
      <AppointmentsSection c={c} save={save} />
      <PaymentsSection c={c} save={save} />

      <section className="card cf-sec">
        <h2>ملاحظات</h2>
        <textarea className="in" rows={4} value={c.clientNotes || ""} onChange={set("clientNotes")} placeholder="أي تفاصيل أخرى عن العميل أو المشروع" />
      </section>
    </div>
  );
}

function Summary({ c }) {
  const p = paymentTotals(c);
  const s = sessionsOf(c);
  const next = sortAppts(c.appointments).find((a) => a.date >= todayIso() && !a.done);
  return (
    <div className="cf-kpis">
      <div className="card kpi"><span className="sub">الموعد القادم</span><b>{next ? `${apptLabel(next.type)} · ${arDate(next.date)}` : "لا يوجد"}</b></div>
      <div className="card kpi"><span className="sub">جلسات التصوير</span><b>{s.done} تمت من {s.planned || s.booked}</b></div>
      <div className="card kpi"><span className="sub">المسدد</span><b className="num">{money(p.paid)}</b></div>
      <div className="card kpi"><span className="sub">المتبقي</span><b className={`num${p.remaining ? " due" : ""}`}>{money(p.remaining)}</b></div>
    </div>
  );
}

// ---------------------------------------------------------------- quotes
function QuotesSection({ c, save, user }) {
  const [quotes] = useCollection("quotes");
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const ids = c.quoteIds || [];
  const ready = (quotes || []).filter((q) => q.data);
  const linked = ready.filter((q) => ids.includes(q.id));
  const sameName = ready.filter((q) => !ids.includes(q.id) && c.name && q.data?.client === c.name);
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
      <h2>عروض الأسعار المرفقة</h2>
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

// ---------------------------------------------------------------- payments
function PaymentsSection({ c, save }) {
  const [quotes] = useCollection("quotes");
  const [edit, setEdit] = useState(null);
  const t = paymentTotals(c);
  const pays = [...(c.payments || [])].sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const quoteSum = (quotes || []).filter((q) => (c.quoteIds || []).includes(q.id)).reduce((s, q) => s + (q.total || 0), 0);

  function submit(e) {
    e.preventDefault();
    if (!(Number(edit.amount) > 0)) return toast("اكتب المبلغ", "error");
    const p = { ...edit, id: edit.id || newId(), amount: Number(edit.amount) };
    save({ ...c, payments: [...(c.payments || []).filter((x) => x.id !== p.id), p] }, true);
    setEdit(null);
    toast("تم حفظ الدفعة");
  }

  return (
    <section className="card cf-sec">
      <div className="row">
        <h2>المبالغ والمدفوعات</h2>
        <span className="spacer" />
        <button className="lq sm primary" onClick={() => setEdit({ date: todayIso(), amount: "", method: "transfer", note: "" })}>+ دفعة</button>
      </div>
      <div className="row">
        <label className="f inline">المبلغ المتفق عليه (ر.س)
          <input className="in auto num" dir="ltr" inputMode="decimal" value={c.agreed ?? ""} onChange={(e) => save({ ...c, agreed: e.target.value.replace(/[^\d.]/g, "") })} style={{ width: 150 }} />
        </label>
        {!!quoteSum && String(quoteSum) !== String(c.agreed) && (
          <button className="lq sm" onClick={() => save({ ...c, agreed: String(quoteSum) }, true)}>استخدم إجمالي العروض المرفقة ({money(quoteSum)})</button>
        )}
      </div>
      <div className="pay-totals">
        <span>المتفق عليه <b className="num">{money(t.agreed)}</b></span>
        <span>المسدد <b className="num ok">{money(t.paid)}</b></span>
        <span>المتبقي <b className={`num${t.remaining ? " due" : ""}`}>{money(t.remaining)}</b></span>
        {!!t.over && <span>زيادة <b className="num">{money(t.over)}</b></span>}
      </div>

      {edit && (
        <form className="grid g4" onSubmit={submit}>
          <label className="f">التاريخ<input className="in" type="date" required value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} /></label>
          <label className="f">المبلغ (ر.س)<input className="in num" dir="ltr" inputMode="decimal" required value={edit.amount} onChange={(e) => setEdit({ ...edit, amount: e.target.value.replace(/[^\d.]/g, "") })} /></label>
          <label className="f">طريقة الدفع
            <select className="in" value={edit.method} onChange={(e) => setEdit({ ...edit, method: e.target.value })}>
              {PAY_METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </label>
          <label className="f">ملاحظة<input className="in" value={edit.note || ""} onChange={(e) => setEdit({ ...edit, note: e.target.value })} placeholder="دفعة أولى، عربون..." /></label>
          <div className="row" style={{ gridColumn: "1 / -1" }}>
            <button className="lq primary sm">حفظ الدفعة</button>
            <button type="button" className="lq sm" onClick={() => setEdit(null)}>إلغاء</button>
          </div>
        </form>
      )}

      {!pays.length ? <div className="empty sm">لم تُسجل دفعات بعد.</div> : (
        <ul className="cf-list">
          {pays.map((p) => (
            <li key={p.id}>
              <b className="num">{money(p.amount)}</b>
              <span className="sub">{arDate(p.date)} · {payLabel(p.method)}{p.note ? ` · ${p.note}` : ""}</span>
              <span className="spacer" />
              <button className="lq sm" onClick={() => setEdit({ ...p, amount: String(p.amount) })}>تعديل</button>
              <ConfirmButton className="lq sm danger" ask="تأكيد" onConfirm={() => save({ ...c, payments: (c.payments || []).filter((x) => x.id !== p.id) }, true)}>حذف</ConfirmButton>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
