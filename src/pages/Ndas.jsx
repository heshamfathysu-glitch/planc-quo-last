// Non-disclosure agreements log: search, current / signed, and a new agreement.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { useCollection } from "../lib/store.js";
import { statusOf, statusInfo, NDA_STATUSES } from "../lib/nda.js";
import { createNda } from "../lib/newNda.js";

export default function Ndas() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [items] = useCollection("ndas");
  const [st, setSt] = useState("all");
  const [qx, setQx] = useState("");
  const [busy, setBusy] = useState(false);

  const rows = (items || [])
    .filter((n) => st === "all" || statusOf(n) === st)
    .filter((n) => !qx || JSON.stringify([n.number, n.client?.name, n.client?.rep, n.purpose]).includes(qx))
    .sort((a, b) => String(b.number).localeCompare(String(a.number)) || b.updatedAt.localeCompare(a.updatedAt));

  async function start() {
    if (busy) return;
    setBusy(true);
    try { nav(`/nda/${(await createNda(user)).id}`); } catch { setBusy(false); }
  }

  return (
    <div>
      <div className="page-head">
        <h1>اتفاقيات عدم الإفصاح</h1>
        <div className="row">
          <input className="in search" type="search" aria-label="بحث في الاتفاقيات" placeholder="بحث..." value={qx} onChange={(e) => setQx(e.target.value)} />
          <button className="lq primary" disabled={busy} onClick={start}>{busy ? "جار الإنشاء..." : "+ إنشاء ملف NDA"}</button>
        </div>
      </div>

      <div className="tabs" style={{ marginBottom: 16 }}>
        <button className={`tab${st === "all" ? " on" : ""}`} onClick={() => setSt("all")}>الكل</button>
        {NDA_STATUSES.map((s) => <button key={s.id} className={`tab${st === s.id ? " on" : ""}`} onClick={() => setSt(s.id)}>{s.label}</button>)}
      </div>

      <div className="card tablewrap">
        {!rows.length ? <div className="empty">{items === null ? "جار التحميل..." : "لا توجد اتفاقيات بعد. اضغط \"إنشاء ملف NDA\" لإنشاء أول اتفاقية."}</div> : (
          <table className="t cards">
            <thead><tr><th>رقم الاتفاقية</th><th>الطرف الثاني</th><th>الممثل</th><th>التاريخ</th><th>الحالة</th></tr></thead>
            <tbody>
              {rows.map((n) => {
                const s = statusInfo(statusOf(n));
                return (
                  <tr key={n.id}>
                    <td className="lead ltr-cell"><Link to={`/nda/${n.id}`}>{n.number || "بدون رقم"}</Link></td>
                    <td data-label="الطرف الثاني">{n.client?.name || "—"}</td>
                    <td data-label="الممثل">{n.client?.rep || "—"}</td>
                    <td className="sub" data-label="التاريخ">{n.date}</td>
                    <td className="end"><span className={`badge st-${s.cls}`}>{s.label}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
