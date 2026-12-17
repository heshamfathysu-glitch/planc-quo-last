// اللوحة المالية: live view of the PLAN C accounting workbook (Google Sheet).
// Reads through the Apps Script link (src/lib/sheetSync.js) and refreshes by
// itself when the sheet changes. KPI tiles and the trend chart follow the
// 21st.dev "KPI Stat Card" pattern (count-up, delta badge, crosshair tooltip),
// rebuilt in plain CSS for this app.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../auth.jsx";
import { toast } from "../ui.jsx";
import { fmt } from "../lib/format.js";
import { call, getLink, saveLink, newToken, scriptCode, syncError, DEMO } from "../lib/sheetSync.js";
import { subscribe, reset as resetWatch, refresh as refreshWatch, SHEET_AR } from "../lib/sheetWatch.js";
import { SCRIPT_VERSION } from "../lib/sheetEdit.js";
import FinanceData from "./FinanceData.jsx";
import { parseBook, delta, runway, concentration, health, vatDue, MONTH_OPTIONS, monthLabel } from "../lib/finance.js";
import "../finance.css";

const SAR = (n) => `${fmt(Math.round(n))} ر.س`;

export default function Finance() {
  const { user, isAdmin } = useAuth();
  const [link, setLink] = useState(undefined); // undefined = loading, null = not linked
  const [book, setBook] = useState(null);
  const [raw, setRaw] = useState(null);
  const [tab, setTab] = useState("analysis");
  const [meta, setMeta] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState(false);
  const version = useRef(null); // the change-log version of the last read

  useEffect(() => { getLink().then(setLink, () => setLink(null)); }, []);

  const load = useCallback(async (quiet) => {
    if (!link) return;
    if (!quiet) setBusy(true);
    try {
      const r = await call(link, "read");
      setBook(parseBook(r.sheets));
      setRaw(r.sheets);
      setMeta({ title: r.title, readAt: r.readAt, script: r.script || 1 });
      version.current = r.version;
      setErr("");
    } catch (e) {
      setErr(syncError(e));
    } finally {
      setBusy(false);
    }
  }, [link]);

  useEffect(() => { load(); }, [load]);

  // the sheet logs every edit (shared poller with the bell); when the log grows, read the book again
  useEffect(() => {
    if (!link) return;
    return subscribe((st) => {
      if (st.version === null || version.current === null || st.version <= version.current) return;
      const fresh = st.changes.filter((c) => c.id > version.current && c.source === "sheet");
      if (fresh.length) toast(`تم تحديث الملف: ${[...new Set(fresh.map((c) => SHEET_AR[c.sheet] || c.sheet))].join("، ")}`);
      version.current = st.version;
      load(true);
    });
  }, [link, load]);

  const setPeriod = async (year, month) => {
    setBusy(true);
    try {
      await call(link, "period", { year, month, by: user?.name });
      await load(true);
      toast(`الفترة: ${monthLabel(month)} ${year}`);
    } catch (e) { toast(syncError(e), "error"); setBusy(false); }
  };

  if (link === undefined) return <div className="empty" role="status">جار التحميل...</div>;
  if (!link && !isAdmin) {
    return <div className="empty" role="status">اللوحة المالية غير مربوطة بملف Google Sheet بعد. اطلب من المدير ربطها من هذه الصفحة.</div>;
  }
  if (!link || setup) {
    return <Setup link={link} user={user} onDone={(l) => { setLink(l); setSetup(false); resetWatch(); }} onCancel={link ? () => setSetup(false) : null} />;
  }

  return (
    <div className="fin">
      <div className="page-head">
        <div>
          <h1>اللوحة المالية</h1>
          <span className="eyebrow-en" dir="ltr">FINANCE · LIVE FROM GOOGLE SHEETS</span>
        </div>
        <div className="fin-tools">
          <span className={`fin-live${err ? " off" : ""}`} title={meta?.title || ""}>
            <i aria-hidden="true" />{err ? "غير متصل" : meta ? `متصل · ${new Date(meta.readAt).toLocaleTimeString("ar-SA-u-nu-latn", { hour: "2-digit", minute: "2-digit" })}` : "جار الاتصال"}
          </span>
          {link.sheetUrl && <a className="lq sm" href={link.sheetUrl} target="_blank" rel="noreferrer">فتح الملف</a>}
          <button className="lq sm" onClick={() => load()} disabled={busy}>{busy ? "جار التحديث..." : "تحديث"}</button>
          {isAdmin && <button className="lq sm" onClick={() => setSetup(true)}>إعدادات الربط</button>}
        </div>
      </div>

      {err && <div className="fin-err" role="alert">{err}</div>}
      {isAdmin && meta && meta.script < SCRIPT_VERSION && <UpdateScript token={link.token} />}
      {book && (
        <div className="seg fin-tabs" role="tablist" aria-label="القسم">
          <button role="tab" aria-selected={tab === "analysis"} className={tab === "analysis" ? "on" : ""} onClick={() => setTab("analysis")}>التحليلات</button>
          <button role="tab" aria-selected={tab === "data"} className={tab === "data" ? "on" : ""} onClick={() => setTab("data")}>البيانات والتعديل</button>
        </div>
      )}
      {!book ? (!err && <div className="empty" role="status">جار قراءة الملف...</div>) : tab === "analysis" ? (
        <Board data={book} busy={busy} onPeriod={setPeriod} />
      ) : (
        <FinanceData raw={raw} link={link} user={user} onSaved={async (r) => { version.current = Math.max(version.current, r.version || 0); await load(true); refreshWatch(); }} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ board
const TILES = [
  { key: "sales", label: "المبيعات", en: "SALES", series: "sales", prev: "sales" },
  { key: "collected", label: "المحصّل", en: "COLLECTED", series: "collected", prev: "collected" },
  { key: "receivable", label: "على العملاء", en: "RECEIVABLE", series: "receivables" },
  { key: "net", label: "صافي الربح", en: "NET PROFIT", series: "net", prev: "net" },
  { key: "cash", label: "النقد", en: "CASH", series: "cash", prev: "cash" },
];

function Board({ data, busy, onPeriod }) {
  const [pick, setPick] = useState("sales");
  const tile = TILES.find((t) => t.key === pick);
  const months = data.monthly;
  const rw = runway(data), conc = concentration(data), hl = health(data), vat = vatDue(data);
  const years = data.period.years.length ? data.period.years : [String(Number(data.period.year) - 1), data.period.year, String(Number(data.period.year) + 1)];

  return (
    <>
      <section className="fin-period" aria-label="الفترة">
        <div className="seg" role="group" aria-label="السنة">
          {years.map((y) => (
            <button key={y} className={y === data.period.year ? "on" : ""} disabled={busy} aria-pressed={y === data.period.year} onClick={() => onPeriod(y, data.period.month)}>{y}</button>
          ))}
        </div>
        <div className="seg months" role="group" aria-label="الشهر">
          {MONTH_OPTIONS.map((m) => (
            <button key={m} className={m === data.period.month ? "on" : ""} disabled={busy} aria-pressed={m === data.period.month} onClick={() => onPeriod(data.period.year, m)}>{monthLabel(m)}</button>
          ))}
        </div>
        <p className="fin-note">اختيار الفترة يغيّر لوحة الملف نفسه (DASHBOARD) وقائمة الدخل والميزانية فيه.</p>
      </section>

      <section className="kpis" aria-label="الأرقام الرئيسية">
        {TILES.map((t) => {
          const v = data.kpi[t.key];
          const d = t.prev ? delta(v, data.previous[t.prev]) : null;
          return (
            <button key={t.key} className={`kpi${pick === t.key ? " on" : ""}${v < 0 ? " neg" : ""}`} aria-pressed={pick === t.key} onClick={() => setPick(t.key)}>
              <span className="kpi-label">{t.label}<em dir="ltr">{t.en}</em></span>
              <span className="kpi-value" dir="ltr"><CountUp value={v} /></span>
              <span className="kpi-foot">
                {d === null ? <span className="delta flat">لا مقارنة</span> : <Delta d={d} />}
                <Spark values={months.map((m) => m[t.series])} />
              </span>
            </button>
          );
        })}
      </section>

      <section className="card fin-chart">
        <div className="sec-row">
          <h2 className="sec-h">{tile.label} شهرياً</h2>
          <span className="fin-note">{data.period.label}</span>
        </div>
        <TrendChart key={tile.series} months={months} field={tile.series} label={tile.label} />
      </section>

      <div className="fin-grid">
        <section className="card">
          <h2 className="sec-h">من يدين لنا</h2>
          <Ageing rows={data.ageing} />
          {data.receivables.length ? (
            <ul className="fin-list">
              {data.receivables.map((r) => (
                <li key={r.invoice}>
                  <div><b>{r.client}</b><small dir="ltr">{r.invoice} · {r.due}</small></div>
                  <div className="end">
                    <b dir="ltr">{SAR(r.outstanding)}</b>
                    {r.days > 0 ? <span className="pill warn">متأخر {r.days} يوم</span> : <span className="pill">لم يستحق</span>}
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="empty">لا توجد مبالغ مستحقة.</p>}
        </section>

        <section className="card">
          <h2 className="sec-h">ربحية المشاريع</h2>
          <Bars items={data.projects.map((p) => ({ name: p.name, sub: p.client, value: p.gross, tag: `${p.margin.toFixed(0)}%`, warn: p.margin < 30 }))} empty="لا توجد مشاريع بإيرادات." />
          <p className="fin-note">الرقم = إجمالي الربح · النسبة = الهامش (أقل من 30% يظهر بتنبيه).</p>
        </section>

        <section className="card">
          <h2 className="sec-h">أكبر المصروفات</h2>
          <Bars items={data.expenseCats.map((e) => ({ name: EXP_AR[e.name] || e.name, value: e.amount }))} empty="لا توجد مصروفات في هذه الفترة." />
        </section>

        <section className="card fin-smart">
          <h2 className="sec-h">مؤشرات ذكية</h2>
          <div className="smart">
            <div className={`chip-card${rw.cash <= 0 ? " bad" : ""}`}>
              <span>مدة بقاء النقد</span>
              <b>{rw.cash <= 0 ? "النقد سالب" : rw.months === null ? "—" : `${rw.months.toFixed(1)} شهر`}</b>
              <small>متوسط الصرف الشهري {SAR(rw.burn)}</small>
            </div>
            <div className={`chip-card${conc.risky ? " warn" : ""}`}>
              <span>تركّز العملاء</span>
              <b dir="ltr">{conc.share.toFixed(0)}%</b>
              <small>{conc.client ? `من المبيعات عند ${conc.client}` : "—"}{conc.risky ? " · اعتماد عالٍ على عميل واحد" : ""}</small>
            </div>
            {vat && (
              <div className={`chip-card${vat.net > 0 ? " warn" : ""}`}>
                <span>ضريبة الربع الحالي</span>
                <b dir="ltr">{SAR(vat.net)}</b>
                <small>{vat.quarter} · آخر موعد للإقرار <bdi dir="ltr">{vat.due}</bdi></small>
              </div>
            )}
            <div className={`chip-card${data.payables.length ? " warn" : ""}`}>
              <span>علينا للموردين والمستقلين</span>
              <b dir="ltr">{SAR(data.payables.reduce((s, p) => s + p.outstanding, 0))}</b>
              <small>{data.payables.length ? data.payables.map((p) => p.name).slice(0, 2).join("، ") : "لا شيء مستحق"}</small>
            </div>
          </div>
        </section>

        <section className="card fin-health">
          <h2 className="sec-h">صحة الدفتر</h2>
          <div className="health-top">
            <Ring value={hl.score} />
            <div>
              <b>{hl.ok} من {hl.total} فحصاً سليم</b>
              <p className="fin-note">من ورقة CONTROL في الملف. أي خطأ يعني أن تقريراً قد لا يكون دقيقاً.</p>
            </div>
          </div>
          {hl.issues.length > 0 && (
            <ul className="checks">
              {hl.issues.map((c) => (
                <li key={c.n} className={c.status}>
                  <span className="st">{c.status === "error" ? "✕ خطأ" : "! تنبيه"}</span>
                  <div><b dir="ltr">{c.check}</b><small dir="ltr">{c.fix}</small></div>
                  {c.value !== 0 && <span className="val" dir="ltr">{fmt(c.value)}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <h2 className="sec-h">ماذا تقول الأرقام</h2>
          <ul className="says">
            {data.attention.filter((a) => a.status !== "ok").map((a, i) => <li key={"a" + i} className={a.status} dir="ltr">{a.text}</li>)}
            {data.insights.map((t, i) => <li key={"i" + i} dir="ltr">{t}</li>)}
          </ul>
        </section>
      </div>

      <section className="card">
        <h2 className="sec-h">الملخص الشهري</h2>
        <div className="tablewrap">
          <table className="t fin-table">
            <thead><tr><th>الشهر</th><th>المبيعات</th><th>المحصّل</th><th>المصروفات</th><th>صافي الربح</th><th>النقد آخر الشهر</th></tr></thead>
            <tbody>
              {months.filter((m) => m.sales || m.opex || m.cashOut || m.collected).map((m) => (
                <tr key={m.key}>
                  <td>{m.label}</td>
                  <td dir="ltr">{fmt(m.sales)}</td><td dir="ltr">{fmt(m.collected)}</td><td dir="ltr">{fmt(m.opex + m.direct)}</td>
                  <td dir="ltr" className={m.net < 0 ? "neg" : ""}>{fmt(m.net)}</td><td dir="ltr" className={m.cash < 0 ? "neg" : ""}>{fmt(m.cash)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

const EXP_AR = {
  "Salaries & Wages": "الرواتب", Housing: "السكن", Car: "السيارة", Fuel: "الوقود", "Software & Subscriptions": "البرامج والاشتراكات",
  "Internet & Communication": "الإنترنت والاتصالات", Marketing: "التسويق", Office: "المكتب", "Bank Fees": "رسوم بنكية",
  "Professional Services": "خدمات مهنية", Depreciation: "الإهلاك", "Other Operating Expenses": "مصروفات أخرى",
};

// ------------------------------------------------------------ small parts
function useCountUp(value, ms = 700) {
  const [v, setV] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setV(value); from.current = value; return; }
    const start = performance.now(), a = from.current;
    let raf;
    const step = (t) => {
      const k = Math.min((t - start) / ms, 1), e = 1 - Math.pow(1 - k, 3);
      const x = a + (value - a) * e;
      setV(x); from.current = x;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return v;
}
function CountUp({ value }) { return <>{fmt(Math.round(useCountUp(value)))}</>; }

function Delta({ d }) {
  const up = d >= 0;
  return <span className={`delta ${up ? "up" : "down"}`} dir="ltr">{up ? "▲" : "▼"} {Math.abs(d).toFixed(1)}%</span>;
}

function Spark({ values }) {
  const nz = values.findIndex((x) => x !== 0);
  const pts = values.slice(Math.max(0, Math.min(nz < 0 ? values.length : nz, values.length - 6)));
  if (pts.length < 2) return null;
  const min = Math.min(...pts, 0), max = Math.max(...pts, 0), span = max - min || 1;
  const d = pts.map((v, i) => `${i ? "L" : "M"}${(i / (pts.length - 1)) * 80},${2 + (1 - (v - min) / span) * 22}`).join(" ");
  return <svg className="spark" viewBox="0 0 80 26" aria-hidden="true"><path d={d} /></svg>;
}

const W = 640, H = 220, PT = 16, PB = 28, PL = 8, PR = 8;
function TrendChart({ months, field, label }) {
  const [hover, setHover] = useState(null);
  const ref = useRef(null);
  const vals = months.map((m) => m[field]);
  const nz = vals.findIndex((v) => v !== 0);
  const shown = months.slice(Math.max(0, Math.min(nz < 0 ? months.length : nz, months.length - 6)));
  const ys = shown.map((m) => m[field]);
  const min = Math.min(0, ...ys), max = Math.max(0, ...ys), span = max - min || 1;
  const x = (i) => PL + (shown.length > 1 ? (i / (shown.length - 1)) * (W - PL - PR) : (W - PL - PR) / 2);
  const y = (v) => PT + (1 - (v - min) / span) * (H - PT - PB);
  const line = ys.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join(" ");
  const area = `${line} L${x(ys.length - 1)},${y(0)} L${x(0)},${y(0)} Z`;
  if (!shown.length) return <p className="empty">لا توجد بيانات شهرية.</p>;
  const move = (e) => {
    const r = ref.current.getBoundingClientRect();
    const k = Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1);
    setHover(Math.round(k * (shown.length - 1)));
  };
  const key = (e) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); const dir = e.key === "ArrowRight" ? 1 : -1; setHover((h) => Math.min(Math.max((h ?? (dir > 0 ? -1 : shown.length)) + dir, 0), shown.length - 1)); }
    if (e.key === "Escape") setHover(null);
  };
  const h = hover !== null ? shown[hover] : null;
  return (
    <div className="trend" dir="ltr" ref={ref} tabIndex={0} role="img" aria-label={`${label} لكل شهر`} onPointerMove={move} onPointerLeave={() => setHover(null)} onKeyDown={key}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <defs>
          <linearGradient id="finfill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--fin-line)" stopOpacity="0.28" /><stop offset="1" stopColor="var(--fin-line)" stopOpacity="0" /></linearGradient>
        </defs>
        <line className="zero" x1={PL} x2={W - PR} y1={y(0)} y2={y(0)} />
        <path d={area} fill="url(#finfill)" />
        <path className="ln" d={line} />
        {h && <line className="cross" x1={x(hover)} x2={x(hover)} y1={PT} y2={H - PB} />}
        {h && <circle className="dot" cx={x(hover)} cy={y(ys[hover])} r="5" />}
      </svg>
      <div className="axis">{shown.map((m) => <span key={m.key}>{m.label}</span>)}</div>
      {h && (
        <div className="tip" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(ys[hover]) / H) * 100}%` }} dir="rtl">
          <span>{h.label}</span><b dir="ltr">{SAR(ys[hover])}</b>
        </div>
      )}
    </div>
  );
}

function Bars({ items, empty }) {
  if (!items.length) return <p className="empty">{empty}</p>;
  const max = Math.max(...items.map((i) => Math.abs(i.value)), 1);
  return (
    <ul className="bars">
      {items.slice(0, 8).map((it) => (
        <li key={it.name} title={`${it.name}: ${SAR(it.value)}`}>
          <div className="bar-top"><span>{it.name}{it.sub && it.sub !== it.name && <small> · {it.sub}</small>}</span><b dir="ltr">{fmt(Math.round(it.value))}{it.tag && <em className={it.warn ? "warn" : ""}>{it.tag}</em>}</b></div>
          <div className="track"><i style={{ width: `${(Math.abs(it.value) / max) * 100}%` }} className={it.value < 0 ? "neg" : ""} /></div>
        </li>
      ))}
    </ul>
  );
}

const AGE_AR = { Current: "لم يستحق", "1-30": "1-30 يوم", "31-60": "31-60", "61-90": "61-90", "90+": "+90" };
function Ageing({ rows }) {
  const total = rows.reduce((s, r) => s + r.amount, 0);
  if (!total) return null;
  return (
    <div className="ageing">
      <div className="age-bar" role="img" aria-label="أعمار الديون">
        {rows.filter((r) => r.amount > 0).map((r, i) => <i key={r.bucket} className={`b${i}`} style={{ flexGrow: r.amount }} title={`${AGE_AR[r.bucket] || r.bucket}: ${SAR(r.amount)}`} />)}
      </div>
      <ul className="age-legend">
        {rows.filter((r) => r.amount > 0).map((r, i) => <li key={r.bucket}><i className={`b${i}`} />{AGE_AR[r.bucket] || r.bucket} <b dir="ltr">{fmt(r.amount)}</b></li>)}
      </ul>
    </div>
  );
}

function Ring({ value }) {
  const r = 30, c = 2 * Math.PI * r;
  const cls = value >= 90 ? "ok" : value >= 70 ? "warn" : "error";
  return (
    <svg className={`ring ${cls}`} viewBox="0 0 76 76" role="img" aria-label={`صحة الدفتر ${value}%`}>
      <circle cx="38" cy="38" r={r} className="bg" />
      <circle cx="38" cy="38" r={r} className="fg" strokeDasharray={`${(value / 100) * c} ${c}`} transform="rotate(-90 38 38)" />
      <text x="38" y="43" textAnchor="middle">{value}%</text>
    </svg>
  );
}

// an older script is deployed: show how to paste the new one as a new version
function UpdateScript({ token }) {
  const copy = async () => {
    try { await navigator.clipboard.writeText(scriptCode(token)); toast("تم نسخ السكربت الجديد"); }
    catch { toast("تعذر النسخ تلقائياً", "error"); }
  };
  return (
    <div className="fin-update" role="status">
      <div>
        <b>يوجد إصدار أحدث من السكربت (للتعديل من الموقع).</b>
        <p>انسخه، ثم في Apps Script: احذف القديم والصق الجديد واحفظ، ثم <span dir="ltr">Deploy → Manage deployments → ✎ Edit → Version: New version → Deploy</span>. الرابط يبقى كما هو.</p>
      </div>
      <button className="lq primary sm" onClick={copy}>نسخ السكربت الجديد</button>
    </div>
  );
}

// ------------------------------------------------------------------ setup
function Setup({ link, user, onDone, onCancel }) {
  const [token] = useState(() => link?.token || newToken());
  const [url, setUrl] = useState(link?.url || "");
  const [sheetUrl, setSheetUrl] = useState(link?.sheetUrl || "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const code = useMemo(() => scriptCode(token), [token]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(code); toast("تم نسخ السكربت"); }
    catch { toast("تعذر النسخ تلقائياً: حدّد النص في المربع وانسخه", "error"); }
  };
  const test = async () => {
    const l = { url: url.trim(), token, sheetUrl };
    if (l.url !== DEMO && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(l.url)) { setMsg("الرابط يجب أن يبدأ بـ https://script.google.com/macros/s/ وينتهي بـ /exec"); return; }
    setBusy(true); setMsg("");
    try {
      const r = await call(l, "ping");
      await saveLink(l, user);
      toast(`تم الربط بالملف: ${r.title}`);
      onDone(l);
    } catch (e) { setMsg(syncError(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="fin fin-setup">
      <div className="page-head"><div><h1>ربط ملف Google Sheet</h1><span className="eyebrow-en" dir="ltr">CONNECT THE FINANCE SHEET</span></div>
        {onCancel && <button className="lq sm" onClick={onCancel}>رجوع</button>}
      </div>
      <ol className="steps">
        <li className="card">
          <h2>1. انسخ السكربت</h2>
          <p>السكربت فيه مفتاح سري خاص بك. لا تشاركه مع أحد.</p>
          <div className="row"><button className="lq primary" onClick={copy}>نسخ السكربت</button></div>
          <textarea className="in code" readOnly value={code} rows={5} dir="ltr" onFocus={(e) => e.target.select()} aria-label="نص السكربت" />
        </li>
        <li className="card">
          <h2>2. الصقه في الملف وانشره</h2>
          <ol className="howto">
            <li>افتح ملف Google Sheet، ثم من القائمة: <b dir="ltr">Extensions → Apps Script</b>.</li>
            <li>احذف ما في <b dir="ltr">Code.gs</b> والصق السكربت، ثم اضغط حفظ (أيقونة القرص).</li>
            <li>اضغط <b dir="ltr">Deploy → New deployment</b>، ومن الترس اختر <b dir="ltr">Web app</b>.</li>
            <li><b dir="ltr">Execute as: Me</b> و <b dir="ltr">Who has access: Anyone</b>، ثم <b dir="ltr">Deploy</b>.</li>
            <li>اضغط <b dir="ltr">Authorize access</b> واختر حسابك، ثم <b dir="ltr">Advanced → Go to … (unsafe)</b> ثم <b dir="ltr">Allow</b> (هذا طبيعي لأن السكربت خاص بك).</li>
            <li>انسخ <b dir="ltr">Web app URL</b> (ينتهي بـ <span dir="ltr">/exec</span>).</li>
          </ol>
        </li>
        <li className="card">
          <h2>3. الصق الرابط هنا</h2>
          <label className="f">رابط السكربت (Web app URL)
            <input className="in" dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://script.google.com/macros/s/.../exec" />
          </label>
          <label className="f">رابط الملف نفسه (اختياري، لزر «فتح الملف»)
            <input className="in" dir="ltr" value={sheetUrl} onChange={(e) => setSheetUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/..." />
          </label>
          {msg && <div className="fin-err" role="alert">{msg}</div>}
          <div className="row"><button className="lq primary" onClick={test} disabled={busy || !url.trim()}>{busy ? "جار الاختبار..." : "اختبار وحفظ"}</button></div>
          <p className="fin-note">الرابط والمفتاح يُحفظان لحساب المدير فقط، ولا يظهران في الكود العام. إذا عدّلت السكربت لاحقاً اختر Deploy → Manage deployments → Edit → New version حتى يبقى الرابط نفسه.</p>
        </li>
      </ol>
    </div>
  );
}
