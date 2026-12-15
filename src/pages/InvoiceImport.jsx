// "استيراد من فاتورة PDF": a box at the top of the invoice editor (all three
// types). Reads an invoice file, shows what was read with a tick per field,
// and fills the ticked fields. Our own PDFs come back exactly; other text
// PDFs are read in the browser; images and scans go to Claude on the
// user's own subscription.
import { useEffect, useRef, useState } from "react";
import { readInvoicePdf, parseFullReply, reviewRows, applyImport, INVOICE_FULL_PROMPT } from "../lib/invoiceImport.js";
import { openInClaude } from "../lib/claude.js";
import { toast } from "../ui.jsx";

export default function InvoiceImport({ inv, onApply }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState("pick");
  const [why, setWhy] = useState("");
  const [found, setFound] = useState(null);
  const [ticked, setTicked] = useState({});
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState("");
  const fileRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const esc = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

  const rows = found ? reviewRows(found, inv) : [];

  function show(f) {
    setFound(f);
    const t = {};
    for (const r of reviewRows(f, inv)) t[r.key] = r.empty;
    setTicked(t);
    setStep("review");
  }

  async function pick(file) {
    setBusy(true);
    try {
      const f = await readInvoicePdf(file);
      if (f) show(f);
      else {
        setWhy(/pdf/i.test(file.type) || /\.pdf$/i.test(file.name)
          ? "لم نجد نصا مقروءا في هذا الملف (ربما صورة ممسوحة). اقرأه بـ Claude:"
          : "الصور تُقرأ عبر Claude من اشتراكك:");
        setStep("claude");
      }
    } catch (err) {
      toast(err?.message || "تعذرت قراءة الملف", "error");
    } finally {
      setBusy(false);
    }
  }

  function readReply() {
    try { show(parseFullReply(reply)); } catch (err) { toast(err.message, "error"); }
  }

  function apply() {
    const keys = Object.keys(ticked).filter((k) => ticked[k]);
    if (!keys.length) return toast("اختر حقلا واحدا على الأقل");
    onApply(applyImport(inv, found, keys));
    toast(`تمت تعبئة ${keys.length} ${keys.length > 2 && keys.length < 11 ? "حقول" : "حقلا"}. راجعها في المحرر.`);
    setOpen(false);
  }

  const setAll = (fn) => setTicked(Object.fromEntries(rows.map((r) => [r.key, fn(r)])));

  return (
    <>
      <div className="card row" style={{ gap: 10 }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <b>استيراد من فاتورة PDF</b>
          <div className="sub" style={{ fontSize: 13 }}>اختر فاتورة (PDF أو صورة) لتُقرأ بياناتها وتُعبأ في الحقول، ثم عدّل عليها.</div>
        </div>
        <button type="button" className="lq" onClick={() => { setStep("pick"); setWhy(""); setFound(null); setReply(""); setOpen(true); }}>استيراد فاتورة</button>
      </div>
      {open && (
        <>
          <div className="dialog-backdrop" onClick={() => setOpen(false)} />
          <div className="dialog card" role="dialog" aria-modal="true" aria-label="استيراد من فاتورة PDF">
            <div className="row">
              <b>استيراد من فاتورة PDF</b>
              <span className="spacer" />
              <button type="button" className="lq sm" aria-label="إغلاق" onClick={() => setOpen(false)}>إغلاق</button>
            </div>

            {step === "pick" && (
              <div className="grid" style={{ gap: 12 }}>
                <p className="sub">الفواتير المصدّرة من التطبيق تُستورد كما حُفظت تماما. أي ملف PDF آخر يُقرأ داخل المتصفح مجانا، والصورة أو الملف الممسوح يُقرأ عبر Claude من اشتراكك.</p>
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="lq primary" disabled={busy} onClick={() => fileRef.current.click()}>{busy ? "جار القراءة..." : "اختر الفاتورة"}</button>
                  <button type="button" className="lq" onClick={() => { setWhy(""); setStep("claude"); }}>اقرأها بـ Claude مباشرة</button>
                </div>
                <input ref={fileRef} type="file" accept="application/pdf,.pdf,image/*" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) pick(f); }} />
              </div>
            )}

            {step === "claude" && (
              <div className="grid" style={{ gap: 12 }}>
                {why && <p className="sub">{why}</p>}
                <ol className="steps">
                  <li>
                    اضغط الزر: يفتح Claude برسالة جاهزة (ونسخة منها في الحافظة).
                    <div><button type="button" className="lq primary sm" onClick={() => openInClaude(INVOICE_FULL_PROMPT, { attach: "أرفق الفاتورة ثم أرسل." })}>فتح Claude</button></div>
                  </li>
                  <li>أرفق صورة الفاتورة أو ملفها في Claude ثم أرسل.</li>
                  <li>
                    انسخ رد Claude كاملا والصقه هنا:
                    <textarea className="in" dir="ltr" rows={5} value={reply} onChange={(e) => setReply(e.target.value)} placeholder='{"number": "...", "items": [...]}' />
                  </li>
                </ol>
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="lq primary" disabled={!reply.trim()} onClick={readReply}>قراءة الرد</button>
                  <button type="button" className="lq" onClick={() => setStep("pick")}>رجوع</button>
                </div>
                <p className="sub" style={{ fontSize: 12 }}>يُستخدم اشتراكك في Claude بدون تكلفة إضافية. الملف لا يُرفع للتطبيق.</p>
              </div>
            )}

            {step === "review" && found && (
              <div className="grid" style={{ gap: 12 }}>
                <p className="sub">
                  {found.exact ? "فاتورة من التطبيق: البيانات مطابقة تماما. " : "راجع ما قُرئ. "}
                  الحقول المحددة فقط تُعبأ، وبيانات المورّد (PLAN C) لا تتغير.
                  {found.type && found.type !== inv.type && " نوع الفاتورة المقروءة مختلف: تُحوَّل أسعار الوحدة إلى نوع هذه الفاتورة إلا إذا حددت \"نوع الفاتورة\"."}
                </p>
                {rows.length ? (
                  <div className="import-rows" style={{ display: "grid", gap: 6, maxHeight: "50vh", overflow: "auto" }}>
                    {rows.map((r) => (
                      <label key={r.key} className="check" style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                        <input type="checkbox" checked={!!ticked[r.key]} onChange={(e) => setTicked({ ...ticked, [r.key]: e.target.checked })} />
                        <span style={{ minWidth: 130 }}><b>{r.label}</b></span>
                        <span dir="auto" className="sub" style={{ flex: 1, textAlign: "right", overflowWrap: "anywhere" }}>{r.value}</span>
                      </label>
                    ))}
                  </div>
                ) : <p className="sub">لم تظهر بيانات في الملف.</p>}
                <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="lq primary" disabled={!rows.length} onClick={apply}>تعبئة الحقول المحددة</button>
                  <button type="button" className="lq sm" onClick={() => setAll((r) => r.empty)}>الحقول الفارغة فقط</button>
                  <button type="button" className="lq sm" onClick={() => setAll((r) => r.key !== "type" && r.key !== "number")}>استبدال الكل</button>
                  {!found.exact && <button type="button" className="lq sm" onClick={() => { setWhy("النتيجة غير دقيقة؟ اقرأ الفاتورة بـ Claude:"); setStep("claude"); }}>النتيجة غير دقيقة؟ اقرأها بـ Claude</button>}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
