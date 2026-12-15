// Statement of account (كشف حساب) for one client or supplier: a period,
// the running balance, PDF and Excel, and sending by WhatsApp or email.
import { useMemo, useState } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { useCollection, useSetting } from "../lib/store.js";
import { statement, aging, normName, waLink, waPhone, mailLink, statementMessage } from "../lib/accounts.js";
import { statementReport, periodText } from "../lib/accountReports.js";
import { money2 } from "../lib/invoice.js";
import { renderReport } from "../pdf/render.js";
import { xlsxBlob } from "../lib/xlsx.js";
import { saveFile, shareFile, canShareFiles } from "../lib/share.js";
import { toast, Loading, Contact } from "../ui.jsx";
import { createEntry } from "../lib/entryOps.js";
import { useAuth } from "../auth.jsx";

export default function Statement() {
  const { type: rawType, name: rawName } = useParams();
  const type = rawType === "supplier" ? "supplier" : "client";
  const name = normName(rawName);
  const client = type === "client";
  const { user } = useAuth();
  const nav = useNavigate();
  const theme = useSetting("theme", null);
  const [invoices] = useCollection("invoices");
  const [entries] = useCollection("entries");
  const [people] = useCollection(client ? "clients" : "suppliers");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState("");

  const data = useMemo(() => ({ invoices: invoices || [], entries: entries || [] }), [invoices, entries]);
  if (invoices === null || entries === null) return <Loading />;

  const st = statement(type, name, data, from, to);
  const ag = aging(type, name, data);
  const person = (people || []).find((p) => normName(p.name) === name) || {};
  const period = from || to ? periodText(from, to) : "";
  const msg = statementMessage(type, name, st, period);
  const report = () => statementReport(type, name, st, from, to);

  async function run(what) {
    if (busy) return;
    setBusy(what);
    try {
      const r = report();
      if (what === "xlsx") { saveFile(xlsxBlob([r.sheet]), r.file + ".xlsx"); toast("تم تصدير ملف Excel"); return; }
      const blob = await renderReport(r.pdf, theme);
      if (what === "pdf") { saveFile(blob, r.file + ".pdf"); toast("تم تصدير ملف PDF"); return; }
      const how = await shareFile(blob, r.file + ".pdf", `كشف حساب ${name}`, msg);
      if (how === "downloaded") toast("تم تنزيل الملف. أرفقه في واتساب أو البريد بنفسك.");
    } catch (e) {
      toast(String(e?.message || "تعذر إنشاء الملف"), "error");
    } finally {
      setBusy("");
    }
  }
  // WhatsApp and email links carry the text only, so the file is saved first
  async function send(how) {
    if (how === "wa" && !waPhone(person.phone)) return toast(client ? "أضف رقم جوال العميل في سجل العملاء أولا" : "أضف رقم جوال المورد في قائمة الموردين أولا", "error");
    if (how === "mail" && !person.email) return toast(client ? "أضف بريد العميل في سجل العملاء أولا" : "أضف بريد المورد في قائمة الموردين أولا", "error");
    const url = how === "wa" ? waLink(person.phone, msg) : mailLink(person.email, `كشف حساب ${name} - PLAN C`, msg + "\n\n(كشف الحساب مرفق)");
    if (how === "wa") window.open(url, "_blank", "noopener"); else window.location.assign(url);
    if (!canShareFiles()) {
      try {
        const r = report();
        saveFile(await renderReport(r.pdf, theme), r.file + ".pdf");
        toast("تم تنزيل كشف الحساب. أرفقه في الرسالة.");
      } catch { /* the message still opens */ }
    }
  }
  async function newMove() {
    const kind = client ? "receipt" : "payment";
    const e = await createEntry(kind, user, { partyType: type, partyName: name });
    nav(`/entry/${e.id}`);
  }

  const balLabel = client ? (st.closing >= 0 ? "المستحق على العميل" : "رصيد لصالح العميل") : (st.closing >= 0 ? "المستحق للمورد" : "رصيد على المورد");

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>كشف حساب: {name}</h1>
          <div className="sub">{client ? "عميل" : "مورد"} · <Contact phone={person.phone} email={person.email} /></div>
        </div>
        <div className="row editor-actions">
          <button className="lq" onClick={newMove}>+ {client ? "سند قبض" : "سند صرف"}</button>
          <Link className="lq" to={`/accounts?tab=${client ? "debtors" : "creditors"}`}>{client ? "المدينون" : "الدائنون"}</Link>
        </div>
      </div>

      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="card stat"><span>{balLabel}</span><b>{money2(Math.abs(st.closing))}</b><span>ريال سعودي</span></div>
        <div className="card stat"><span>متأخر</span><b>{money2(ag.overdue)}</b><span>{ag.oldest ? <>أقدم استحقاق <span dir="ltr">{ag.oldest}</span></> : "لا يوجد"}</span></div>
        <div className="card stat"><span>مدين في الفترة</span><b>{money2(st.debit)}</b><span>{client ? "فواتير" : "مدفوعات"}</span></div>
        <div className="card stat"><span>دائن في الفترة</span><b>{money2(st.credit)}</b><span>{client ? "مدفوعات" : "فواتير مشتريات"}</span></div>
      </div>

      <div className="card row" style={{ marginBottom: 16, justifyContent: "space-between" }}>
        <div className="row">
          <label className="row" style={{ gap: 6 }}>من<input className="in auto" type="date" dir="ltr" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="row" style={{ gap: 6 }}>إلى<input className="in auto" type="date" dir="ltr" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          {(from || to) && <button className="lq sm" onClick={() => { setFrom(""); setTo(""); }}>كل الفترات</button>}
        </div>
        <div className="row">
          <button className="lq sm primary" disabled={!!busy} onClick={() => run("pdf")}>{busy === "pdf" ? "جار الإنشاء..." : "PDF"}</button>
          <button className="lq sm" disabled={!!busy} onClick={() => run("xlsx")}>Excel</button>
          <button className="lq sm" disabled={!!busy} onClick={() => run("share")}>{busy === "share" ? "جار التجهيز..." : "مشاركة الملف"}</button>
          <button className="lq sm acc-wa" onClick={() => send("wa")}>واتساب</button>
          <button className="lq sm" onClick={() => send("mail")}>إيميل</button>
        </div>
      </div>

      <div className="card tablewrap">
        {!st.rows.length && !st.opening ? <div className="empty">لا توجد حركات {period ? "في هذه الفترة" : "لهذا الطرف"}</div> : (
          <table className="t cards">
            <thead><tr><th>البيان</th><th>التاريخ</th><th>المرجع</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead>
            <tbody>
              {from && <tr><td className="lead"><b>رصيد سابق</b></td><td className="sub" data-label="التاريخ">{from}</td><td></td><td></td><td></td><td data-label="الرصيد"><b>{money2(st.opening)}</b></td></tr>}
              {st.rows.map((l, i) => (
                <tr key={i}>
                  <td className="lead">{l.desc}</td>
                  <td className="sub" data-label="التاريخ">{l.date}</td>
                  <td className="ltr-cell" data-label="المرجع">{l.link ? <Link to={l.link}>{l.ref || "—"}</Link> : l.ref}</td>
                  <td data-label="مدين">{l.debit ? money2(l.debit) : "—"}</td>
                  <td data-label="دائن">{l.credit ? money2(l.credit) : "—"}</td>
                  <td data-label="الرصيد"><b>{money2(l.balance)}</b></td>
                </tr>
              ))}
              <tr className="acc-total"><td className="lead"><b>الإجمالي</b></td><td></td><td></td><td data-label="مدين"><b>{money2(st.debit)}</b></td><td data-label="دائن"><b>{money2(st.credit)}</b></td><td data-label="الرصيد"><b>{money2(st.closing)}</b></td></tr>
            </tbody>
          </table>
        )}
      </div>
      <p className="sub" style={{ fontSize: 13, marginTop: 10 }}>
        على الجوال، «مشاركة الملف» يفتح قائمة المشاركة مع ملف PDF مرفقا لتختار واتساب أو البريد. زرا واتساب وإيميل يكتبان الرسالة فقط ولا يرفقان الملف.
      </p>
    </div>
  );
}
