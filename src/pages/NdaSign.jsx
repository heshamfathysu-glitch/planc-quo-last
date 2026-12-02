// The client's signing page (#/sign/<token>): no account needed. Shows the
// agreement, takes the client's name, title and signature, and offers the
// signed PDF afterwards. Reads and writes only ndaShares/<token>.
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { get, put } from "../lib/store.js";
import { renderNda, downloadNda } from "../pdf/render.js";
import Preview from "../pdf/Preview.jsx";
import { LOGO } from "../theme.js";
import { Toaster, Loading, Footer, toast } from "../ui.jsx";
import SignaturePad from "./SignaturePad.jsx";
import { isPerson } from "../lib/nda.js";

const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);

export default function NdaSign() {
  const { token } = useParams();
  const [sh, setSh] = useState(undefined);
  const [form, setForm] = useState({ name: "", title: "", img: "", w: 0, h: 0, agree: false });
  const [blob, setBlob] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = "توقيع اتفاقية عدم الإفصاح | PLAN C";
    get("ndaShares", token).then((s) => {
      setSh(s || null);
      const c = s?.doc?.client || {};
      if (s) setForm((f) => ({ ...f, name: (isPerson(c) ? c.name : c.rep) || "", title: isPerson(c) ? "" : c.title || "" }));
    }, () => setSh(null));
  }, [token]);

  // the agreement as it reads now, with the client's signature once given
  const doc = sh ? { ...sh.doc, sign: { ...sh.doc.sign, client: sh.clientSig || { name: form.name, title: form.title, date: "", img: "" } } } : null;

  useEffect(() => {
    if (!sh) return;
    const t = setTimeout(() => {
      renderNda(doc, sh.theme).then((r) => { URL.revokeObjectURL(r.url); setBlob(r.blob); }, () => {});
    }, 300);
    return () => clearTimeout(t);
  }, [sh, form.name, form.title]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit() {
    if (!form.name.trim()) return toast("اكتب اسمك", "error");
    if (!form.img) return toast("ارسم توقيعك ثم اضغط اعتماد التوقيع", "error");
    if (!form.agree) return toast("أكّد موافقتك على بنود الاتفاقية", "error");
    setBusy(true);
    try {
      const clientSig = { name: form.name.trim(), title: form.title.trim(), date: today(), img: form.img, w: form.w, h: form.h };
      const next = { ...sh, clientSig, signedAt: new Date().toISOString() };
      const out = await put("ndaShares", next, null);
      if (!out) throw new Error("save");
      setSh(next);
      toast("تم توقيع الاتفاقية، شكرا لك");
    } catch {
      toast("تعذر حفظ التوقيع. تأكد من الاتصال بالإنترنت ثم حاول مرة أخرى.", "error");
    } finally { setBusy(false); }
  }

  const head = (
    <header className="topbar">
      <img className="logo" src={LOGO} alt="PLAN C" width="69" height="32" />
    </header>
  );

  if (sh === undefined) return <div className="shell">{head}<main id="main"><Loading /></main></div>;
  if (!sh) {
    return (
      <div className="shell">{head}
        <main id="main">
          <section className="hero notfound">
            <h1>الرابط غير صالح</h1>
            <p className="sub">ربما تم إلغاء هذه الاتفاقية أو تغيّر الرابط. تواصل مع فريق PLAN C للحصول على رابط جديد.</p>
          </section>
          <Footer />
        </main>
      </div>
    );
  }

  const done = !!sh.clientSig?.img;
  const d = sh.doc;
  return (
    <div className="shell">
      {head}
      <main id="main">
        <div className="page-head">
          <div>
            <h1>اتفاقية عدم إفصاح</h1>
            <div className="sub">بين {d.planc?.name || "PLAN C"} و{d.client?.name || "العميل"} · <span dir="ltr">{d.number}</span></div>
          </div>
          <div className="row">
            <button className="lq" onClick={() => downloadNda(doc, sh.theme).catch(() => toast("تعذر إنشاء ملف PDF", "error"))}>{done ? "تحميل النسخة الموقعة PDF" : "تحميل PDF"}</button>
          </div>
        </div>

        <div className="editor sign-page">
          <div className="edit-col">
            {done ? (
              <div className="card grid" role="status">
                <b>تم توقيع الاتفاقية</b>
                <span className="sub">وقّع {sh.clientSig.name} بتاريخ {sh.clientSig.date}. يمكنك تحميل نسختك الموقعة من الزر بالأعلى، وستصل نسخة أيضا من فريق PLAN C.</span>
              </div>
            ) : (
              <div className="card grid">
                <b>توقيع الطرف الثاني</b>
                <span className="sub" style={{ fontSize: 13 }}>راجع الاتفاقية في المعاينة، ثم اكتب اسمك وصفتك ووقّع في المساحة أدناه.</span>
                <div className="grid g2">
                  <label className="f">الاسم<input className="in" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
                  {!isPerson(d.client) && <label className="f">الصفة<input className="in" placeholder="مثل: المدير العام" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>}
                </div>
                <SignaturePad value={form} allowUpload onChange={(s) => setForm({ ...form, ...s })} />
                <label className="row" style={{ gap: 8, fontSize: 14 }}>
                  <input type="checkbox" checked={form.agree} onChange={(e) => setForm({ ...form, agree: e.target.checked })} />
                  قرأت الاتفاقية وأوافق على جميع بنودها
                </label>
                <div className="row">
                  <button className="lq primary" disabled={busy} onClick={submit}>{busy ? "جار الحفظ..." : "توقيع الاتفاقية"}</button>
                </div>
              </div>
            )}
          </div>
          <div className="preview">
            <Preview blob={blob} />
          </div>
        </div>
        <Footer />
      </main>
      <Toaster />
    </div>
  );
}
