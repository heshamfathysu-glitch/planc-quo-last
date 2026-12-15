// الحسابات: one register for sales invoices, purchase bills, receipts and
// payments; debtors (مدين) and creditors (دائن) with their balances; the
// suppliers list; and reports to PDF and Excel. Sales invoices are read from
// the invoices section as they are, so nothing is typed twice.
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { useCollection, useSetting } from "../lib/store.js";
import { createEntry } from "../lib/entryOps.js";
import {
  ENTRY_KINDS, SALES, registerRows, balances, totals, vatSummary, expensesByCategory, ksaToday,
} from "../lib/accounts.js";
import { balancesReport, registerReport, vatSheet, periodText } from "../lib/accountReports.js";
import { money2 } from "../lib/invoice.js";
import { renderReport } from "../pdf/render.js";
import { xlsxBlob } from "../lib/xlsx.js";
import { saveFile, shareFile } from "../lib/share.js";
import { toast, Loading, Contact } from "../ui.jsx";
import Registry from "./Registry.jsx";

const TABS = [
  ["register", "السجل"], ["debtors", "المدينون"], ["creditors", "الدائنون"], ["suppliers", "الموردون"], ["reports", "التقارير"],
];

const SUPPLIER_FIELDS = [
  { key: "name", label: "الاسم" },
  { key: "category", label: "التصنيف (مصور، معدات، مطبعة...)" },
  { key: "contact", label: "الشخص المسؤول" },
  { key: "phone", label: "الجوال", ltr: true },
  { key: "email", label: "البريد", ltr: true },
  { key: "city", label: "المدينة" },
  { key: "vat", label: "الرقم الضريبي", ltr: true },
  { key: "cr", label: "السجل التجاري", ltr: true },
  { key: "bank", label: "البنك" },
  { key: "iban", label: "الآيبان", ltr: true },
  { key: "notes", label: "ملاحظات", wide: true },
];

const yearStart = () => ksaToday().slice(0, 4) + "-01-01";

// PDF / Excel / share buttons for one report
export function ReportButtons({ make, theme, title, extraSheets = [] }) {
  const [busy, setBusy] = useState("");
  async function run(what) {
    if (busy) return;
    setBusy(what);
    try {
      const r = make();
      if (what === "xlsx") { saveFile(xlsxBlob([r.sheet, ...extraSheets]), r.file + ".xlsx"); toast("تم تصدير ملف Excel"); }
      else {
        const blob = await renderReport(r.pdf, theme);
        if (what === "pdf") { saveFile(blob, r.file + ".pdf"); toast("تم تصدير ملف PDF"); }
        else {
          const how = await shareFile(blob, r.file + ".pdf", title);
          if (how === "downloaded") toast("هذا المتصفح لا يشارك الملفات، فتم تنزيل الملف لترفقه بنفسك");
        }
      }
    } catch (e) {
      toast(String(e?.message || "تعذر إنشاء الملف"), "error");
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="row">
      <button className="lq sm" disabled={!!busy} onClick={() => run("pdf")}>{busy === "pdf" ? "جار الإنشاء..." : "PDF"}</button>
      <button className="lq sm" disabled={!!busy} onClick={() => run("xlsx")}>Excel</button>
      <button className="lq sm" disabled={!!busy} onClick={() => run("share")}>{busy === "share" ? "جار التجهيز..." : "مشاركة"}</button>
    </div>
  );
}

export default function Accounts() {
  const { user, isAdmin } = useAuth();
  const nav = useNavigate();
  const theme = useSetting("theme", null);
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "register";
  const setTab = (t) => setParams(t === "register" ? {} : { tab: t }, { replace: true });
  const [invoices] = useCollection("invoices");
  const [entries] = useCollection("entries");
  const [clients] = useCollection("clients");
  const [suppliers] = useCollection("suppliers");
  const [busy, setBusy] = useState(false);

  const data = useMemo(() => ({ invoices: invoices || [], entries: entries || [] }), [invoices, entries]);
  const loading = invoices === null || entries === null;
  const sum = useMemo(() => totals(data), [data]);

  async function start(kind) {
    if (busy) return;
    setBusy(true);
    try { nav(`/entry/${(await createEntry(kind, user)).id}`); } catch { setBusy(false); }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>الحسابات</h1>
          <div className="sub">المدين والدائن، فواتير المشتريات، سندات القبض والصرف، والتقارير.</div>
        </div>
        {isAdmin && <Link className="lq navy" to="/finance">اللوحة المالية (Google Sheet)</Link>}
      </div>

      <div className="grid g4 acc-kpis" style={{ marginBottom: 16 }}>
        <div className="card stat"><span>لنا عند العملاء</span><b>{money2(sum.receivable)}</b><span>منها متأخر {money2(sum.lateIn)}</span></div>
        <div className="card stat"><span>علينا للموردين</span><b>{money2(sum.payable)}</b><span>منها متأخر {money2(sum.lateOut)}</span></div>
        <div className="card stat"><span>الصافي</span><b>{money2(sum.net)}</b><span>{sum.net >= 0 ? "لصالح PLAN C" : "على PLAN C"}</span></div>
        <div className="card stat"><span>كل المبالغ</span><b style={{ fontSize: 20 }}>ريال سعودي</b><span>تُحدّث مع كل فاتورة وسند</span></div>
      </div>

      <div className="grid g4" style={{ marginBottom: 20 }}>
        {ENTRY_KINDS.map((k) => (
          <button key={k.id} className="card tile invoice-new" disabled={busy} onClick={() => start(k.id)} style={{ textAlign: "start", display: "grid", gap: 6 }}>
            <b>+ {k.label}</b>
            <span className="sub" style={{ fontSize: 13 }}>{k.hint}</span>
          </button>
        ))}
      </div>

      <div className="tabs" role="tablist" style={{ marginBottom: 16 }}>
        {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={`tab${tab === id ? " on" : ""}`} onClick={() => setTab(id)}>{label}</button>)}
      </div>

      {loading && tab !== "suppliers" ? <Loading /> : (
        <>
          {tab === "register" && <Register data={data} theme={theme} />}
          {tab === "debtors" && <Balances type="client" data={data} people={clients} theme={theme} />}
          {tab === "creditors" && <Balances type="supplier" data={data} people={suppliers} theme={theme} />}
          {tab === "suppliers" && (
            <Registry
              col="suppliers"
              title="الموردون"
              fields={SUPPLIER_FIELDS}
              columns={[
                { key: "name", label: "الاسم" },
                { key: "category", label: "التصنيف" },
                { key: "phone", label: "التواصل", wide: true, render: (r) => <Contact phone={r.phone} email={r.email} /> },
              ]}
              extra={{ label: "الرصيد", render: (r) => <Link to={`/statement/supplier/${encodeURIComponent(r.name)}`}>كشف حساب</Link> }}
            />
          )}
          {tab === "reports" && <Reports data={data} theme={theme} />}
        </>
      )}
    </div>
  );
}

// ---- the register: everything, newest first, with filters
function Register({ data, theme }) {
  const [qx, setQx] = useState("");
  const [kind, setKind] = useState("all");
  const [month, setMonth] = useState("");
  const [archived, setArchived] = useState(false);
  const [withFiles, setWithFiles] = useState(false);
  const all = useMemo(() => registerRows(data), [data]);
  const months = useMemo(() => [...new Set(all.map((r) => String(r.date || "").slice(0, 7)).filter(Boolean))].sort().reverse(), [all]);
  const rows = all
    .filter((r) => r.archived === archived)
    .filter((r) => kind === "all" || r.kind === kind)
    .filter((r) => !month || String(r.date).startsWith(month))
    .filter((r) => !withFiles || r.files > 0)
    .filter((r) => !qx || [r.number, r.ref, r.party, r.desc, r.category].join(" ").includes(qx));
  const nArchived = all.filter((r) => r.archived).length;
  const from = month ? month + "-01" : "";
  const to = month ? new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).toISOString().slice(0, 10) : "";

  return (
    <>
      <div className="row" style={{ marginBottom: 10, justifyContent: "space-between" }}>
        <div className="row">
          <input className="in search" type="search" aria-label="بحث في السجل" placeholder="بحث بالرقم أو الاسم..." value={qx} onChange={(e) => setQx(e.target.value)} />
          <select className="in auto" aria-label="الشهر" value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="">كل الأشهر</option>
            {months.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <label className="row" style={{ gap: 6, fontSize: 14 }}><input type="checkbox" checked={withFiles} onChange={(e) => setWithFiles(e.target.checked)} />فيه مرفقات</label>
        </div>
        <ReportButtons theme={theme} title="سجل الحسابات" make={() => registerReport(rows, from, to)} />
      </div>
      <div className="tabs" style={{ marginBottom: 10 }}>
        <button className={`tab${kind === "all" ? " on" : ""}`} onClick={() => setKind("all")}>الكل</button>
        <button className={`tab${kind === "sale" ? " on" : ""}`} onClick={() => setKind("sale")}>{SALES.label}</button>
        {ENTRY_KINDS.map((k) => <button key={k.id} className={`tab${kind === k.id ? " on" : ""}`} onClick={() => setKind(k.id)}>{k.label}</button>)}
      </div>
      <div className="tabs" style={{ marginBottom: 16 }}>
        <button className={`tab${!archived ? " on" : ""}`} onClick={() => setArchived(false)}>الحالية</button>
        <button className={`tab${archived ? " on" : ""}`} onClick={() => setArchived(true)}>الأرشيف{nArchived ? ` (${nArchived})` : ""}</button>
      </div>
      <div className="card tablewrap">
        {!rows.length ? <div className="empty">{archived ? "لا يوجد شيء في الأرشيف" : all.length ? "لا توجد نتائج لهذا البحث" : "لا توجد حركات بعد. ابدأ بفاتورة مشتريات أو سند من الأزرار بالأعلى، وفواتير المبيعات الصادرة تظهر هنا تلقائيا."}</div> : (
          <table className="t cards">
            <thead><tr><th>الرقم</th><th>النوع</th><th>الطرف</th><th>التاريخ</th><th>البيان</th><th>المبلغ</th><th>المتبقي</th><th>الحالة</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="lead ltr-cell"><Link to={r.link}>{r.number || "بدون رقم"}</Link>{r.files > 0 && <span className="sub" title="مرفقات"> 📎{r.files}</span>}</td>
                  <td data-label="النوع"><span className={`badge acc-k-${r.kind}`}>{r.kindLabel}</span></td>
                  <td data-label="الطرف">{r.party || "—"}</td>
                  <td className="sub" data-label="التاريخ">{r.date}</td>
                  <td className="sub" data-label="البيان">{[r.category, r.desc].filter(Boolean).join(" · ") || "—"}</td>
                  <td data-label="المبلغ">{money2(r.amount)} ر.س</td>
                  <td className="sub" data-label="المتبقي">{r.kind === "sale" || r.kind === "bill" ? money2(r.remaining) : "—"}</td>
                  <td className="end">{r.status ? <span className={`badge ${r.status === "مدفوعة" ? "st-approved" : r.status === "مدفوعة جزئيا" ? "st-sent" : "st-expired"}`}>{r.status}</span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="sub" style={{ fontSize: 13, marginTop: 10 }}>الأرشفة تخفي الحركة من القائمة فقط، وتبقى محسوبة في الأرصدة وكشوف الحساب.</p>
    </>
  );
}

// ---- debtors (clients) or creditors (suppliers)
function Balances({ type, data, people, theme }) {
  const client = type === "client";
  const [all, setAll] = useState(false);
  const list = useMemo(() => balances(type, data), [type, data]);
  const rows = list.filter((r) => all || r.balance !== 0);
  const contact = (name) => (people || []).find((p) => (p.name || "").trim() === name) || {};
  return (
    <>
      <div className="row" style={{ marginBottom: 12, justifyContent: "space-between" }}>
        <label className="row" style={{ gap: 6, fontSize: 14 }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />إظهار من رصيده صفر</label>
        <ReportButtons theme={theme} title={client ? "تقرير المدينين" : "تقرير الدائنين"} make={() => balancesReport(type, list)} />
      </div>
      <div className="card tablewrap">
        {!rows.length ? <div className="empty">{client ? "لا يوجد عملاء عليهم مبالغ. فواتير المبيعات الصادرة غير المدفوعة تظهر هنا." : "لا توجد مبالغ للموردين. سجّل فاتورة مشتريات غير مدفوعة لتظهر هنا."}</div> : (
          <table className="t cards">
            <thead><tr><th>{client ? "العميل" : "المورد"}</th><th>الرصيد</th><th>لم يحن</th><th>متأخر</th><th>أقدم استحقاق</th><th>التواصل</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const c = contact(r.name);
                return (
                  <tr key={r.name}>
                    <td className="lead"><Link to={`/statement/${type}/${encodeURIComponent(r.name)}`}>{r.name}</Link></td>
                    <td data-label="الرصيد"><b className={r.balance < 0 ? "sub" : ""}>{money2(r.balance)}</b> ر.س</td>
                    <td className="sub" data-label="لم يحن">{money2(r.current)}</td>
                    <td data-label="متأخر">{r.overdue > 0 ? <span className="badge st-rejected">{money2(r.overdue)}</span> : <span className="sub">—</span>}</td>
                    <td className="sub" data-label="أقدم استحقاق">{r.oldest || "—"}</td>
                    <td data-label="التواصل"><Contact phone={c.phone} email={c.email} /></td>
                    <td className="end"><Link className="lq sm" to={`/statement/${type}/${encodeURIComponent(r.name)}`}>كشف حساب</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <p className="sub" style={{ fontSize: 13, marginTop: 10 }}>
        {client ? "العميل يُعرف باسمه كما في الفاتورة. اكتب الاسم بنفس الطريقة في السندات حتى تجتمع حركاته في كشف واحد." : "المورد يُعرف باسمه. اختره من قائمة الموردين في الفاتورة والسند حتى تجتمع حركاته في كشف واحد."}
      </p>
    </>
  );
}

// ---- reports: a period, the VAT guide, expenses by category, exports
function Reports({ data, theme }) {
  const [from, setFrom] = useState(yearStart());
  const [to, setTo] = useState(ksaToday());
  const v = vatSummary(data, from, to);
  const cats = expensesByCategory(data.entries, from, to);
  const inP = (r) => (!from || r.date >= from) && (!to || r.date <= to);
  const reg = registerRows(data).filter(inP);
  const vat = vatSheet(v, cats, from, to);
  const debt = () => balancesReport("client", balances("client", data));
  const cred = () => balancesReport("supplier", balances("supplier", data));
  function workbook() {
    const sheets = [registerReport(reg, from, to).sheet, debt().sheet, cred().sheet, vat];
    saveFile(xlsxBlob(sheets), `الحسابات - ${periodText(from, to)}.xlsx`.replace(/[\\/:*?"<>|]+/g, "-"));
    toast("تم تصدير ملف Excel");
  }
  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="card row">
        <b>الفترة</b>
        <label className="row" style={{ gap: 6 }}>من<input className="in auto" type="date" dir="ltr" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="row" style={{ gap: 6 }}>إلى<input className="in auto" type="date" dir="ltr" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <button className="lq primary sm" onClick={workbook}>ملف Excel شامل</button>
      </div>
      <div className="grid g2">
        <div className="card">
          <b>ضريبة القيمة المضافة للفترة</b>
          <table className="t" style={{ marginTop: 8 }}><tbody>
            <tr><td>المبيعات الخاضعة للضريبة</td><td className="end">{money2(v.sales)}</td></tr>
            <tr><td>ضريبة المبيعات (مخرجات)</td><td className="end">{money2(v.salesVat)}</td></tr>
            <tr><td>المشتريات قبل الضريبة</td><td className="end">{money2(v.buys)}</td></tr>
            <tr><td>ضريبة المشتريات (مدخلات)</td><td className="end">{money2(v.buysVat)}</td></tr>
            <tr><td><b>صافي الضريبة المستحقة</b></td><td className="end"><b>{money2(v.net)} ر.س</b></td></tr>
          </tbody></table>
          <p className="sub" style={{ fontSize: 12, marginTop: 8 }}>للاسترشاد عند تقديم الإقرار، وليس إقرارا رسميا.</p>
        </div>
        <div className="card">
          <b>المصروفات حسب التصنيف</b>
          {!cats.length ? <div className="sub" style={{ marginTop: 8 }}>لا توجد فواتير مشتريات في هذه الفترة</div> : (
            <table className="t" style={{ marginTop: 8 }}><tbody>
              {cats.map((c) => <tr key={c.category}><td>{c.category}</td><td className="end">{money2(c.amount)}</td></tr>)}
              <tr><td><b>الإجمالي</b></td><td className="end"><b>{money2(cats.reduce((s, c) => s + c.amount, 0))} ر.س</b></td></tr>
            </tbody></table>
          )}
        </div>
      </div>
      <div className="card grid" style={{ gap: 12 }}>
        <div className="row" style={{ justifyContent: "space-between" }}><span><b>سجل الفترة</b> <span className="sub">{reg.length} حركة</span></span><ReportButtons theme={theme} title="سجل الحسابات" make={() => registerReport(reg, from, to)} extraSheets={[vat]} /></div>
        <div className="row" style={{ justifyContent: "space-between" }}><b>تقرير المدينين</b><ReportButtons theme={theme} title="تقرير المدينين" make={debt} /></div>
        <div className="row" style={{ justifyContent: "space-between" }}><b>تقرير الدائنين</b><ReportButtons theme={theme} title="تقرير الدائنين" make={cred} /></div>
      </div>
    </div>
  );
}
