// "الفاتورة الضريبية": fills the client's details from a tax invoice.
// A text PDF is read in the browser for free. An image or a scan goes to
// Claude on the user's own subscription: the app opens Claude with a ready
// message, the person attaches the invoice there and pastes the reply back.
import { useEffect, useRef, useState } from "react";
import { readInvoiceFile, parseClaudeReply, INVOICE_PROMPT, INVOICE_FIELDS, FIELD_LABELS } from "../lib/docExtract.js";
import { openInClaude } from "../lib/claude.js";
import { getSetting } from "../lib/store.js";
import { toast } from "../ui.jsx";

const SIDES = [["buyer", "المشتري"], ["seller", "البائع"]];

export default function InvoiceReader({ current = {}, keys, onPatch }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState("pick");
  const [why, setWhy] = useState("");
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState("");
  const [own, setOwn] = useState("");
  const fileRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    getSetting("seller", null).then((s) => setOwn(s?.vat || "")).catch(() => {});
    const esc = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

  function start() {
    setStep("pick"); setWhy(""); setFound(null); setReply(""); setOpen(true);
  }

  async function pick(file) {
    setBusy(true);
    try {
      const f = await readInvoiceFile(file);
      if (f) { setFound(f); setStep("choose"); }
      else {
        setWhy(/pdf/i.test(file.type) || /\.pdf$/i.test(file.name)
          ? "هذا الملف صورة ممسوحة ولا يحتوي نصا. اقرأه بـ Claude:"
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
    try { setFound(parseClaudeReply(reply)); setStep("choose"); }
    catch (err) { toast(err.message, "error"); }
  }

  function use(side) {
    const p = found[side] || {};
    const patch = {};
    for (const k of INVOICE_FIELDS) if (keys.includes(k) && p[k] && !current[k]) patch[k] = p[k];
    const names = Object.keys(patch).map((k) => FIELD_LABELS[k] || k);
    if (!names.length) toast("البيانات الموجودة في الفاتورة مكتوبة مسبقا");
    else { onPatch(patch); toast(`تمت تعبئة: ${names.join("، ")}. راجعها قبل الحفظ.`); }
    setOpen(false);
  }

  const isOwn = (side) => own && found?.[side]?.vat === own;

  return (
    <>
      <button type="button" className="lq sm" onClick={start}>الفاتورة الضريبية (PDF أو صورة)</button>
      {open && (
        <>
          <div className="dialog-backdrop" onClick={() => setOpen(false)} />
          <div className="dialog card" role="dialog" aria-modal="true" aria-label="تعبئة من الفاتورة الضريبية">
            <div className="row">
              <b>تعبئة البيانات من الفاتورة الضريبية</b>
              <span className="spacer" />
              <button type="button" className="lq sm" aria-label="إغلاق" onClick={() => setOpen(false)}>إغلاق</button>
            </div>

            {step === "pick" && (
              <div className="grid" style={{ gap: 12 }}>
                <p className="sub">اختر ملف الفاتورة. ملف PDF الأصلي يُقرأ داخل المتصفح مجانا، والصورة أو الملف الممسوح يُقرأ عبر Claude من اشتراكك.</p>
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
                    <div><button type="button" className="lq primary sm" onClick={() => openInClaude(INVOICE_PROMPT, { attach: "أرفق صورة الفاتورة ثم أرسل." })}>فتح Claude</button></div>
                  </li>
                  <li>أرفق صورة الفاتورة أو ملفها في Claude ثم أرسل.</li>
                  <li>
                    انسخ رد Claude كاملا والصقه هنا:
                    <textarea className="in" dir="ltr" rows={5} value={reply} onChange={(e) => setReply(e.target.value)} placeholder='{"seller": {...}, "buyer": {...}}' />
                  </li>
                </ol>
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="lq primary" disabled={!reply.trim()} onClick={readReply}>قراءة الرد</button>
                  <button type="button" className="lq" onClick={() => setStep("pick")}>رجوع</button>
                </div>
                <p className="sub" style={{ fontSize: 12 }}>يُستخدم اشتراكك في Claude بدون تكلفة إضافية. الصورة لا تُرفع للتطبيق.</p>
              </div>
            )}

            {step === "choose" && found && (
              <div className="grid" style={{ gap: 12 }}>
                <p className="sub">أي طرف هو العميل؟ تُعبأ الحقول الفارغة فقط، وراجعها قبل الحفظ.</p>
                <div className="grid g2">
                  {SIDES.map(([side, label]) => {
                    const p = found[side] || {};
                    const rows = INVOICE_FIELDS.filter((k) => p[k]);
                    return (
                      <div key={side} className="party">
                        <b>{label}{isOwn(side) ? " (PLAN C)" : ""}</b>
                        {rows.length ? (
                          <dl>{rows.map((k) => <div key={k}><dt>{FIELD_LABELS[k]}</dt><dd dir="auto">{p[k]}</dd></div>)}</dl>
                        ) : <p className="sub">لم تظهر بيانات لهذا الطرف.</p>}
                        <button type="button" className={`lq sm${isOwn(side) ? "" : " primary"}`} disabled={!rows.length || isOwn(side)} onClick={() => use(side)}>استخدم بيانات {label}</button>
                      </div>
                    );
                  })}
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="lq sm" onClick={() => { setWhy("النتيجة غير دقيقة؟ اقرأ الفاتورة بـ Claude:"); setStep("claude"); }}>النتيجة غير دقيقة؟ اقرأها بـ Claude</button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
