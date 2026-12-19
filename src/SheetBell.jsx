// Bell next to the user's name: what changed in the finance sheet, newest first.
// Pattern from the 21st.dev Notification Panel (bell, unread badge, grouped by
// day, filter by kind, Escape closes), rebuilt in plain CSS.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { subscribe, lastSeen, markSeen, browserNotify, SHEET_AR } from "./lib/sheetWatch.js";

const dayKey = (iso) => (iso || "").slice(0, 10);
const dayLabel = (k) => {
  const today = new Date().toISOString().slice(0, 10);
  const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  return k === today ? "اليوم" : k === y ? "أمس" : k;
};
const time = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleTimeString("ar-SA-u-nu-latn", { hour: "2-digit", minute: "2-digit" }); };
const show = (v) => { const s = String(v ?? "").trim(); return s ? (s.length > 40 ? s.slice(0, 40) + "…" : s) : "فارغ"; };

export default function SheetBell() {
  const [st, setSt] = useState(null);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState("all");
  const box = useRef(null);

  useEffect(() => subscribe(setSt), []);
  useEffect(() => {
    if (!open) return;
    const k = (e) => e.key === "Escape" && setOpen(false);
    const out = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    window.addEventListener("keydown", k);
    document.addEventListener("pointerdown", out);
    return () => { window.removeEventListener("keydown", k); document.removeEventListener("pointerdown", out); };
  }, [open]);

  if (!st?.link) return null;
  const seen = lastSeen();
  const unread = st.changes.filter((c) => c.id > seen && c.source === "sheet").length;
  const list = st.changes.filter((c) => kind === "all" || c.source === kind);
  const groups = [];
  for (const c of list) {
    const k = dayKey(c.at);
    if (!groups.length || groups[groups.length - 1].k !== k) groups.push({ k, items: [] });
    groups[groups.length - 1].items.push(c);
  }

  return (
    <div className="bell-wrap" ref={box}>
      <button className={`lq sm icon bell${unread ? " ring" : ""}`} aria-haspopup="dialog" aria-expanded={open} aria-label={unread ? `${unread} تحديث جديد في الملف المالي` : "إشعارات الملف المالي"} title="إشعارات الملف المالي" onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
      </button>
      {unread > 0 && <span className="bell-badge" aria-hidden="true">{unread > 9 ? "9+" : unread}</span>}
      {open && (
        <div className="bell-panel" role="dialog" aria-label="تحديثات الملف المالي">
          <div className="bell-head">
            <b>تحديثات الملف</b>
            {st.changes.length > 0 && <button className="linkish" onClick={() => markSeen(st.changes[0].id)}>تعليم الكل كمقروء</button>}
          </div>
          <div className="seg bell-seg" role="group" aria-label="المصدر">
            {[["all", "الكل"], ["sheet", "من الملف"], ["site", "من الموقع"]].map(([k, l]) => (
              <button key={k} className={kind === k ? "on" : ""} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>
            ))}
          </div>
          <div className="bell-list">
            {st.error && <p className="bell-empty">تعذر الاتصال بالملف الآن.</p>}
            {!st.error && !groups.length && <p className="bell-empty">لا توجد تحديثات بعد. أي تعديل في الملف سيظهر هنا.</p>}
            {groups.map((g) => (
              <section key={g.k}>
                <h3>{dayLabel(g.k)}</h3>
                <ul>
                  {g.items.map((c) => (
                    <li key={c.id} className={c.id > seen && c.source === "sheet" ? "new" : ""}>
                      <span className={`src ${c.source}`}>{c.source === "site" ? "الموقع" : "الملف"}</span>
                      <div>
                        <b>{SHEET_AR[c.sheet] || c.sheet} <span dir="ltr">{c.cell}</span></b>
                        <small><bdi>{show(c.old)}</bdi> ← <bdi>{show(c.val)}</bdi></small>
                        {c.by && <small>{c.by}</small>}
                      </div>
                      <time>{time(c.at)}</time>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <div className="bell-foot">
            {browserNotify.supported() && (browserNotify.on()
              ? <button className="linkish" onClick={() => browserNotify.disable()}>إيقاف إشعارات المتصفح</button>
              : <button className="linkish" onClick={() => browserNotify.enable()}>تفعيل إشعارات المتصفح</button>)}
            <Link to="/finance" onClick={() => setOpen(false)}>فتح اللوحة المالية</Link>
          </div>
        </div>
      )}
    </div>
  );
}
