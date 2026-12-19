// البيانات: edit the input sheets of the finance workbook from the site.
// Click a cell to change it (formula cells are locked), or add a row with
// drop-downs taken from the sheet's own lists. Every write goes through the
// Apps Script, which refuses formula cells and logs the change.
import { useMemo, useState } from "react";
import { toast } from "../ui.jsx";
import { fmt } from "../lib/format.js";
import { call, syncError } from "../lib/sheetSync.js";
import { EDIT_SHEETS, sheetTable, optionsFor, lists, nextId, toCell } from "../lib/sheetEdit.js";

export default function FinanceData({ raw, link, user, onSaved }) {
  const [sheet, setSheet] = useState("INVOICES");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const L = useMemo(() => lists(raw), [raw]);
  const table = useMemo(() => sheetTable(raw, sheet), [raw, sheet]);
  const meta = EDIT_SHEETS.find((s) => s.id === sheet);

  const save = async (action, payload, ok) => {
    try {
      const r = await call(link, action, { sheet, by: user?.name, ...payload });
      toast(ok);
      await onSaved(r);
      return true;
    } catch (e) { toast(syncError(e), "error"); return false; }
  };

  const shown = useMemo(() => {
    if (!table) return [];
    const s = q.trim().toLowerCase();
    const rows = s ? table.rows.filter((r) => r.cells.some((c) => String(c).toLowerCase().includes(s))) : table.rows;
    return [...rows].reverse(); // newest first
  }, [table, q]);

  return (
    <div className="fin-data">
      <div className="seg sheets" role="tablist" aria-label="الورقة">
        {EDIT_SHEETS.filter((s) => raw?.[s.id]).map((s) => (
          <button key={s.id} role="tab" aria-selected={sheet === s.id} className={sheet === s.id ? "on" : ""} onClick={() => { setSheet(s.id); setAdding(false); setQ(""); }}>{s.label}</button>
        ))}
      </div>

      {!table ? <p className="empty">هذه الورقة غير موجودة في الملف.</p> : (
        <section className="card">
          <div className="sec-row">
            <h2 className="sec-h">{meta.label} <small className="fin-note" dir="ltr">{sheet}</small></h2>
            <div className="row">
              <input className="in sm-in" type="search" placeholder="بحث" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث في الصفوف" />
              <button className="lq primary sm" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>{adding ? "إلغاء" : "+ إضافة صف"}</button>
            </div>
          </div>
          {adding && <AddRow raw={raw} L={L} table={table} meta={meta} onSave={async (values) => (await save("append", { values }, "تمت إضافة الصف إلى الملف")) && setAdding(false)} />}
          <p className="fin-note">اضغط أي خانة لتعديلها. الخانات الرمادية محسوبة بمعادلات في الملف ولا تُعدّل.</p>
          <div className="tablewrap">
            <table className="t sheet-t">
              <thead><tr>{table.cols.filter((c) => !c.hidden).map((c) => <th key={c.i} className={c.locked ? "lock" : ""} title={c.h}>{c.label}</th>)}</tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r._row}>
                    {table.cols.filter((c) => !c.hidden).map((c) => (
                      <Cell key={c.i} col={c} value={r.cells[c.i]} options={c.locked ? null : optionsFor(raw, sheet, c.h, L)}
                        onSave={(v) => save("update", { row: r._row, values: { [c.h]: v } }, "تم الحفظ في الملف")} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!shown.length && <p className="empty">{q ? "لا نتائج." : "لا توجد صفوف بعد."}</p>}
          </div>
        </section>
      )}
    </div>
  );
}

const display = (col, v) => {
  if (v === "" || v === null || v === undefined) return "";
  if (typeof v === "number" && col.kind !== "text") return col.h === "Gross Margin %" ? `${(v * 100).toFixed(1)}%` : fmt(v);
  return String(v);
};

function Cell({ col, value, options, onSave }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const open = () => { if (col.locked || busy) return; setV(value ?? ""); setEdit(true); };
  const commit = async () => {
    const next = toCell(col.kind, v);
    if (String(next) === String(value ?? "")) { setEdit(false); return; }
    setBusy(true);
    const ok = await onSave(next);
    setBusy(false);
    if (ok) setEdit(false);
  };
  const keys = (e) => {
    if (e.key === "Escape") setEdit(false);
    if (e.key === "Enter" && (col.kind !== "long" || e.ctrlKey || e.metaKey)) { e.preventDefault(); commit(); }
  };
  const num = col.kind === "number" || typeof value === "number";
  if (!edit) {
    return (
      <td className={`${col.locked ? "lock" : "edit"}${busy ? " busy" : ""}`} dir={num ? "ltr" : undefined} title={col.locked ? "محسوب في الملف" : "اضغط للتعديل"}
        tabIndex={col.locked ? undefined : 0} onClick={open} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), open())}>
        <span className="cell-txt">{display(col, value)}</span>
      </td>
    );
  }
  return (
    <td className="editing">
      <Field col={col} options={options} value={v} onChange={setV} onKeyDown={keys} autoFocus />
      <div className="cell-acts">
        <button className="lq primary sm" onClick={commit} disabled={busy}>{busy ? "..." : "حفظ"}</button>
        <button className="lq sm" onClick={() => setEdit(false)} disabled={busy}>إلغاء</button>
      </div>
    </td>
  );
}

function Field({ col, options, value, onChange, ...rest }) {
  if (options?.length) {
    const has = options.includes(String(value ?? ""));
    return (
      <select className="in" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} aria-label={col.label} {...rest}>
        <option value="">—</option>
        {!has && value !== "" && <option value={String(value)}>{String(value)}</option>}
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  }
  if (col.kind === "long") return <textarea className="in" rows={3} value={value} onChange={(e) => onChange(e.target.value)} aria-label={col.label} {...rest} />;
  const type = col.kind === "date" ? "date" : col.kind === "number" ? "number" : col.kind === "email" ? "email" : col.kind === "tel" ? "tel" : "text";
  const val = col.kind === "date" ? String(value ?? "").slice(0, 10) : value;
  return <input className="in" type={type} dir={type === "text" ? undefined : "ltr"} step={type === "number" ? "0.01" : undefined} value={val} onChange={(e) => onChange(e.target.value)} aria-label={col.label} {...rest} />;
}

function AddRow({ raw, L, table, meta, onSave }) {
  const cols = table.cols.filter((c) => !c.locked && !c.hidden);
  const keyCol = table.cols.find((c) => c.h === meta.key);
  const [vals, setVals] = useState(() => {
    const o = {};
    if (keyCol && !keyCol.locked && /ID|Number/.test(meta.key)) o[meta.key] = nextId(table.rows.map((r) => r.cells[keyCol.i]));
    const today = new Date().toISOString().slice(0, 10);
    for (const c of cols) if (c.kind === "date" && /^(Date|Invoice Date|Cost Date|Advance Date)$/.test(c.h)) o[c.h] = today;
    return o;
  });
  const [busy, setBusy] = useState(false);
  const set = (h, v) => setVals((o) => ({ ...o, [h]: v }));
  const submit = async (e) => {
    e.preventDefault();
    const values = {};
    for (const c of cols) { const v = toCell(c.kind, vals[c.h]); if (v !== "") values[c.h] = v; }
    if (!Object.keys(values).length) { toast("املأ خانة واحدة على الأقل", "error"); return; }
    setBusy(true);
    await onSave(values);
    setBusy(false);
  };
  return (
    <form className="add-row" onSubmit={submit}>
      <div className="add-grid">
        {cols.map((c) => (
          <label key={c.i} className={`f${c.kind === "long" ? " wide" : ""}`}>
            <span>{c.label}</span>
            <Field col={c} options={optionsFor(raw, table.name, c.h, L)} value={vals[c.h] ?? ""} onChange={(v) => set(c.h, v)} />
          </label>
        ))}
      </div>
      <div className="row">
        <button className="lq primary" disabled={busy}>{busy ? "جار الإضافة..." : "إضافة إلى الملف"}</button>
        <span className="fin-note">الحالة والإجماليات والضريبة تُحسب في الملف تلقائياً بعد الإضافة.</span>
      </div>
    </form>
  );
}
