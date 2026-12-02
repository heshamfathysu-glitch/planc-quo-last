// Month calendar: days with appointments get a mark (orange = meeting,
// navy = shoot). Pressing a day calls onPick(iso).
import { useState } from "react";
import { monthGrid, MONTHS, WEEK_DAYS, todayIso, apptLabel } from "../lib/clients.js";

export default function Calendar({ appts, selected, onPick }) {
  const today = todayIso();
  const [ym, setYm] = useState(() => {
    const [y, m] = (selected || today).split("-").map(Number);
    return { y, m: m - 1 };
  });
  const cells = monthGrid(ym.y, ym.m);
  const byDay = {};
  for (const a of appts || []) (byDay[a.date] ||= []).push(a);
  const step = (d) => setYm(({ y, m }) => { const t = new Date(y, m + d, 1); return { y: t.getFullYear(), m: t.getMonth() }; });

  return (
    <div className="cal">
      <div className="cal-head">
        <button type="button" className="lq sm icon" aria-label="الشهر السابق" onClick={() => step(-1)}>›</button>
        <b>{MONTHS[ym.m]} <bdi dir="ltr">{ym.y}</bdi></b>
        <button type="button" className="lq sm icon" aria-label="الشهر التالي" onClick={() => step(1)}>‹</button>
      </div>
      <div className="cal-grid" role="grid">
        {WEEK_DAYS.map((d) => <span key={d} className="cal-wd">{d}</span>)}
        {cells.map((c) => {
          const list = byDay[c.iso] || [];
          const cls = ["cal-day", !c.inMonth && "out", c.iso === today && "today", c.iso === selected && "sel", list.length && "has"].filter(Boolean).join(" ");
          const title = list.map((a) => `${apptLabel(a.type)}${a.time ? " " + a.time : ""}${a.clientName ? " · " + a.clientName : ""}`).join("\n");
          return (
            <button type="button" key={c.iso} className={cls} title={title || undefined} aria-label={`${c.day}${list.length ? ` (${list.length} موعد)` : ""}`} onClick={() => onPick?.(c.iso)}>
              <span>{c.day}</span>
              {!!list.length && (
                <i className="dots">{list.slice(0, 3).map((a) => <em key={a.id + (a.clientId || "")} className={a.type === "shoot" ? "shoot" : "meet"} />)}</i>
              )}
            </button>
          );
        })}
      </div>
      <div className="cal-legend sub"><span><em className="meet" />موعد</span><span><em className="shoot" />موعد تصوير</span></div>
    </div>
  );
}
