// One accounts entry: purchase/expense bill, receipt, payment or opening
// balance. Every field saves as you type; photos and files are attached here.
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { get, put, remove, useCollection } from "../lib/store.js";
import { kindOf, EXPENSE_CATEGORIES, PARTY_TYPES, billSummary, billStatus, vatInside, ksaToday } from "../lib/accounts.js";
import { PAY_METHODS, money2 } from "../lib/invoice.js";
import { addAttachment, attachmentBlob, removeAttachment, sizeText } from "../lib/attachments.js";
import { saveFile, shareFile } from "../lib/share.js";
import { toast, ConfirmButton, Loading } from "../ui.jsx";
import NotFound from "./NotFound.jsx";

export default function EntryEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user, isAdmin } = useAuth();
  const [clients] = useCollection("clients");
  const [suppliers] = useCollection("suppliers");
  const [e, setE] = useState(undefined);
  const [saved, setSaved] = useState("");
  const [uploading, setUploading] = useState(0);
  const timer = useRef(null);
  const camRef = useRef(null), fileRef = useRef(null);

  useEffect(() => { get("entries", id).then(setE); }, [id]);
  useEffect(() => () => clearTimeout(timer.current), []);

  if (e === undefined) return <Loading />;
  if (!e) return <NotFound text="هذه الحركة غير موجودة، ربما تم حذفها." />;

  const k = kindOf(e.kind);
  const bill = e.kind === "bill";
  const B = billSummary(e);
  const people = e.partyType === "supplier" ? suppliers : clients;
  const known = (people || []).some((p) => (p.name || "").trim() === (e.partyName || "").trim());

  function save(next, now) {
    setE(next);
    setSaved("جار الحفظ...");
    clearTimeout(timer.current);
    const go = async () => {
      try { await put("entries", next, user); setSaved("تم الحفظ"); } catch { setSaved("تعذر الحفظ، ستُحفظ التعديلات عند التعديل التالي"); }
    };
    if (now) return go();
    timer.current = setTimeout(go, 500);
  }
  const set = (patch) => save({ ...e, ...patch });
  const num = (v) => (v === "" ? 0 : Number(v));

  async function addPerson() {
    const name = (e.partyName || "").trim();
    if (!name) return;
    await put(e.partyType === "supplier" ? "suppliers" : "clients", { name }, user);
    toast(e.partyType === "supplier" ? "تمت إضافة المورد إلى قائمة الموردين" : "تمت إضافة العميل إلى سجل العملاء");
  }

  async function attach(files) {
    const list = [...files];
    if (!list.length) return;
    setUploading((n) => n + list.length);
    let cur = e;
    for (const f of list) {
      try {
        const meta = await addAttachment(f, e.id, user);
        cur = { ...cur, files: [...(cur.files || []), meta] };
        await save(cur, true);
        toast(`تم إرفاق ${meta.name}`);
      } catch (err) {
        toast(String(err?.message || "تعذر إرفاق الملف"), "error");
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }
  async function openFile(f, how) {
    try {
      const { blob, name } = await attachmentBlob(f.id);
      if (how === "save") return saveFile(blob, name);
      if (how === "share") return shareFile(blob, name, name);
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      toast(String(err?.message || "تعذر فتح المرفق"), "error");
    }
  }
  async function dropFile(f) {
    await removeAttachment(f.id);
    save({ ...e, files: (e.files || []).filter((x) => x.id !== f.id) }, true);
    toast("تم حذف المرفق");
  }

  async function archive(on) {
    await save({ ...e, archived: on }, true);
    toast(on ? "تم نقلها إلى الأرشيف" : "تمت استعادتها من الأرشيف");
  }
  async function del() {
    for (const f of e.files || []) await removeAttachment(f.id);
    await remove("entries", id);
    toast("تم الحذف");
    nav("/accounts");
  }

  const statementLink = e.partyName ? `/statement/${e.partyType}/${encodeURIComponent(e.partyName.trim())}` : "";

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{k.label} {e.archived && <span className="badge st-expired" style={{ fontSize: 13 }}>مؤرشفة</span>}</h1>
          <div className="sub"><span dir="ltr">{e.number}</span> · {money2(e.amount)} ر.س{bill && <> · {billStatus(e)}</>} · {e.partyName || "بدون طرف"}</div>
        </div>
        <div className="row editor-actions">
          {statementLink && <Link className="lq" to={statementLink}>كشف الحساب</Link>}
          <button className="lq" onClick={() => archive(!e.archived)}>{e.archived ? "إلغاء الأرشفة" : "أرشفة"}</button>
          {isAdmin && <ConfirmButton onConfirm={del}>حذف</ConfirmButton>}
          <Link className="lq primary" to="/accounts">تم</Link>
        </div>
      </div>

      <div className="grid" style={{ gap: 16, maxWidth: 860 }}>
        <div className="card grid g2">
          {e.kind === "opening" && (
            <label className="f">الطرف
              <select className="in" value={e.partyType} onChange={(ev) => set({ partyType: ev.target.value })}>
                {PARTY_TYPES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
          )}
          <label className="f">{e.partyType === "supplier" ? "المورد" : "العميل"}
            <input className="in" list="entry-people" value={e.partyName || ""} onChange={(ev) => set({ partyName: ev.target.value })} placeholder={e.partyType === "supplier" ? "اختر من الموردين أو اكتب اسما جديدا" : "اختر من العملاء أو اكتب اسما"} />
            <datalist id="entry-people">{(people || []).map((p) => <option key={p.id} value={p.name} />)}</datalist>
          </label>
          {e.partyName?.trim() && !known && people && (
            <div className="row" style={{ alignSelf: "end", minHeight: 46 }}>
              <button className="lq sm" onClick={addPerson}>{e.partyType === "supplier" ? "إضافة إلى الموردين" : "إضافة إلى العملاء"}</button>
            </div>
          )}
          <label className="f">التاريخ<input className="in" type="date" dir="ltr" value={e.date || ""} onChange={(ev) => set({ date: ev.target.value })} /></label>
          <label className="f">الرقم<input className="in" dir="ltr" value={e.number || ""} onChange={(ev) => set({ number: ev.target.value })} /></label>
          {bill && <label className="f">رقم فاتورة المورد<input className="in" dir="ltr" value={e.ref || ""} onChange={(ev) => set({ ref: ev.target.value })} /></label>}
          {bill && (
            <label className="f">التصنيف
              <select className="in" value={e.category || ""} onChange={(ev) => set({ category: ev.target.value })}>
                {[...new Set([...EXPENSE_CATEGORIES, e.category].filter(Boolean))].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          )}
          <label className="f">{bill ? "الإجمالي شامل الضريبة (ر.س)" : "المبلغ (ر.س)"}<input className="in" type="number" min="0" step="0.01" dir="ltr" value={e.amount || 0} onChange={(ev) => set({ amount: num(ev.target.value) })} /></label>
          {bill && (
            <label className="f">منها ضريبة القيمة المضافة (ر.س)
              <div className="row" style={{ flexWrap: "nowrap" }}>
                <input className="in" type="number" min="0" step="0.01" dir="ltr" value={e.vat || 0} onChange={(ev) => set({ vat: num(ev.target.value) })} />
                <button type="button" className="lq sm" onClick={() => set({ vat: vatInside(e.amount) })}>15%</button>
                <button type="button" className="lq sm" onClick={() => set({ vat: 0 })}>بدون</button>
              </div>
            </label>
          )}
          {bill && <label className="f">تاريخ الاستحقاق<input className="in" type="date" dir="ltr" value={e.dueDate || ""} onChange={(ev) => set({ dueDate: ev.target.value })} /></label>}
          {!bill && e.kind !== "opening" && (
            <label className="f">طريقة الدفع
              <select className="in" value={e.method || ""} onChange={(ev) => set({ method: ev.target.value })}>
                {[...new Set([...PAY_METHODS, e.method].filter(Boolean))].map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
          )}
          {!bill && e.kind !== "opening" && <label className="f">عن (رقم فاتورة أو مشروع، اختياري)<input className="in" value={e.ref || ""} onChange={(ev) => set({ ref: ev.target.value })} /></label>}
          <label className="f" style={{ gridColumn: "1 / -1" }}>البيان<input className="in" value={e.desc || ""} onChange={(ev) => set({ desc: ev.target.value })} placeholder={bill ? "مثل: تصوير جلسة مطعم، إيجار عدسة يومين" : ""} /></label>
          <label className="f" style={{ gridColumn: "1 / -1" }}>ملاحظات (اختياري)<textarea className="in" rows={2} value={e.notes || ""} onChange={(ev) => set({ notes: ev.target.value })} /></label>
          {e.kind === "receipt" && <p className="sub" style={{ gridColumn: "1 / -1", fontSize: 13, margin: 0 }}>إذا سجّلت هذه الدفعة في الفاتورة نفسها (المدفوع أو الأقساط) فلا تسجلها هنا أيضا، حتى لا تُحسب مرتين.</p>}
          {e.kind === "opening" && <p className="sub" style={{ gridColumn: "1 / -1", fontSize: 13, margin: 0 }}>{e.partyType === "client" ? "مبلغ قديم على العميل لـ PLAN C قبل استخدام التطبيق." : "مبلغ قديم على PLAN C للمورد قبل استخدام التطبيق."}</p>}
        </div>

        {bill && (
          <div className="card grid">
            <b>الدفع</b>
            <div className="grid g3">
              <label className="f">المدفوع (ر.س)<input className="in" type="number" min="0" step="0.01" dir="ltr" value={e.paid || 0} onChange={(ev) => set({ paid: num(ev.target.value), paidDate: e.paidDate || ksaToday() })} /></label>
              <label className="f">تاريخ الدفع<input className="in" type="date" dir="ltr" value={e.paidDate || ""} onChange={(ev) => set({ paidDate: ev.target.value })} /></label>
              <label className="f">الطريقة
                <select className="in" value={e.method || ""} onChange={(ev) => set({ method: ev.target.value })}>
                  {[...new Set([...PAY_METHODS, e.method].filter(Boolean))].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
            </div>
            <div className="row">
              <button className="lq sm" onClick={() => set({ paid: B.total, paidDate: e.paidDate || ksaToday() })}>مدفوعة بالكامل</button>
              <span className="sub">الإجمالي {money2(B.total)} · المدفوع {money2(B.paid)} · <b>المتبقي {money2(B.remaining)} ر.س</b></span>
            </div>
            <p className="sub" style={{ fontSize: 13, margin: 0 }}>إذا دفعتها لاحقا على دفعات، سجّل كل دفعة بسند صرف بدلا من هذا الحقل.</p>
          </div>
        )}

        <div className="card grid">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <b>المرفقات {(e.files || []).length ? `(${e.files.length})` : ""}</b>
            <div className="row">
              <button className="lq sm" disabled={uploading > 0} onClick={() => camRef.current.click()}>تصوير</button>
              <button className="lq sm" disabled={uploading > 0} onClick={() => fileRef.current.click()}>{uploading ? "جار الإرفاق..." : "إرفاق صورة أو ملف"}</button>
              <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(ev) => { const f = ev.target.files; attach(f); ev.target.value = ""; }} />
              <input ref={fileRef} type="file" accept="image/*,application/pdf,.pdf,.xlsx,.xls,.csv,.doc,.docx" multiple hidden onChange={(ev) => { const f = [...ev.target.files]; ev.target.value = ""; attach(f); }} />
            </div>
          </div>
          {!(e.files || []).length ? <div className="sub">لا توجد مرفقات. صوّر الفاتورة أو الإيصال أو أرفق ملف PDF.</div> : (
            <ul className="acc-files">
              {e.files.map((f) => (
                <li key={f.id}>
                  <span className="acc-file-ic" aria-hidden="true">{f.type?.startsWith("image/") ? "🖼️" : f.type === "application/pdf" ? "📄" : "📎"}</span>
                  <button className="linklike" onClick={() => openFile(f)}>{f.name}</button>
                  <span className="sub">{sizeText(f.size || 0)}</span>
                  <span className="row" style={{ marginInlineStart: "auto" }}>
                    <button className="lq sm" onClick={() => openFile(f, "save")}>تنزيل</button>
                    <button className="lq sm" onClick={() => openFile(f, "share")}>مشاركة</button>
                    <ConfirmButton className="lq sm danger" onConfirm={() => dropFile(f)}>حذف</ConfirmButton>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="sub" style={{ fontSize: 12, margin: 0 }}>الصور تُصغّر تلقائيا. حد الملف الواحد غير الصور 700 كيلوبايت.</p>
        </div>
        <div className="sub" role="status">{saved}</div>
      </div>
    </div>
  );
}
