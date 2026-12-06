// One non-disclosure agreement: parties, clauses (add / edit / move / delete),
// both signatures, and sharing (signing link for the client, PDF to share or
// download). Every field saves as you type, with a live PDF preview.
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { get, put, remove, useSetting, useCollection } from "../lib/store.js";
import { renderNda, downloadNda, shareNda } from "../pdf/render.js";
import Preview from "../pdf/Preview.jsx";
import {
  DEFAULT_CLAUSES, CLIENT_KINDS, isPerson, nationalAddress, clauseLabel, uid, statusOf, statusInfo, missingNda, signed, shareCopy, newToken, signLink,
} from "../lib/nda.js";
import { toast, ConfirmButton, Loading } from "../ui.jsx";
import NotFound from "./NotFound.jsx";
import SignaturePad from "./SignaturePad.jsx";
import { DocButtons } from "./Registry.jsx";

const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const BLANK = { name: "", title: "", date: "", img: "", w: 0, h: 0 };

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export default function NdaEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const theme = useSetting("theme", null);
  const seller = useSetting("seller", null);
  const [clients] = useCollection("clients");
  const [nda, setNda] = useState(undefined);
  const [pdf, setPdf] = useState({ blob: null, error: "" });
  const [saved, setSaved] = useState("");
  const [view, setView] = useState("edit");
  const [busy, setBusy] = useState("");
  const timer = useRef(null);
  const cur = useRef(null);
  useEffect(() => { cur.current = nda; }, [nda]);

  // the client may have signed through the link: bring the signature in
  const pull = useCallback(async (n, quiet) => {
    if (!n?.shareId || signed(n.sign?.client)) return n;
    const sh = await get("ndaShares", n.shareId).catch(() => null);
    if (!sh?.clientSig?.img) {
      if (!quiet) toast("لم يوقّع العميل بعد");
      return n;
    }
    const next = { ...n, sign: { ...n.sign, client: { ...BLANK, ...sh.clientSig } } };
    next.status = statusOf(next);
    setNda(next);
    await put("ndas", next, user);
    toast("وصل توقيع العميل");
    return next;
  }, [user]);

  useEffect(() => {
    get("ndas", id).then((n) => { setNda(n); if (n) pull(n, true); });
  }, [id, pull]);

  // coming back to the tab after sending the link: check for the signature
  useEffect(() => {
    const f = () => { if (document.visibilityState === "visible") pull(cur.current, true); };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, [pull]);

  useEffect(() => {
    if (!nda) return;
    const t = setTimeout(async () => {
      try {
        const r = await renderNda(nda, theme);
        URL.revokeObjectURL(r.url);
        setPdf({ blob: r.blob, error: "" });
      } catch (e) {
        setPdf((p) => ({ ...p, error: String(e.message || e) }));
      }
    }, 450);
    return () => clearTimeout(t);
  }, [nda, theme]);

  if (nda === undefined) return <Loading />;
  if (!nda) return <NotFound text="هذه الاتفاقية غير موجودة، ربما تم حذفها." />;

  const st = statusInfo(statusOf(nda));
  const gaps = missingNda(nda);
  const locked = signed(nda.sign?.client);
  const client = { kind: "company", ...nda.client };
  const person = isPerson(client);

  // keep the copy behind the signing link up to date (until the client signs)
  async function syncShare(n) {
    if (!n.shareId || signed(n.sign?.client)) return;
    const sh = await get("ndaShares", n.shareId);
    if (sh?.clientSig?.img) { await pull(n, true); return; }
    await put("ndaShares", { id: n.shareId, ndaId: n.id, clientSig: null, signedAt: null, ...sh, doc: shareCopy(n), theme }, user);
  }

  function save(next, now) {
    next = { ...next, status: statusOf(next) };
    setNda(next);
    setSaved("جار الحفظ...");
    clearTimeout(timer.current);
    const go = async () => {
      try {
        await put("ndas", next, user);
        await syncShare(next);
        setSaved("تم الحفظ");
      } catch { setSaved("تعذر الحفظ، ستُحفظ التعديلات عند التعديل التالي"); }
    };
    if (now) return go();
    timer.current = setTimeout(go, 600);
  }
  const set = (patch, now) => save({ ...nda, ...patch }, now);
  const setParty = (who, patch) => set({ [who]: { ...nda[who], ...patch } });
  const setSig = (who, patch, now) => set({ sign: { ...nda.sign, [who]: { ...BLANK, ...nda.sign?.[who], ...patch } } }, now);
  const setClause = (i, patch) => set({ clauses: nda.clauses.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const move = (i, d) => {
    const cl = [...nda.clauses];
    [cl[i], cl[i + d]] = [cl[i + d], cl[i]];
    set({ clauses: cl });
  };

  function clientName(name) {
    const c = (clients || []).find((x) => x.name === name);
    if (!c) return setParty("client", { name });
    setParty("client", {
      name, cr: nda.client.cr || c.cr || "", email: nda.client.email || c.email || "", phone: nda.client.phone || c.phone || "",
      address: nda.client.address || [c.district, c.city].filter(Boolean).join("، "),
    });
  }

  // drawn or uploaded: fill the name, title and date when they are empty
  function signAs(who, s) {
    const p = nda[who] || {}, old = nda.sign?.[who] || {};
    const name = who === "planc" ? user?.name : isPerson(p) ? p.name : p.rep;
    const title = who === "client" && !isPerson(p) ? p.title : "";
    setSig(who, s.img ? { ...s, name: old.name || name || "", title: old.title || title || "", date: old.date || today() } : s, true);
  }

  async function makeLink() {
    setBusy("link");
    try {
      let n = cur.current;
      if (!n.shareId) {
        const token = newToken();
        n = { ...n, shareId: token };
        await put("ndaShares", { id: token, ndaId: n.id, doc: shareCopy(n), theme, clientSig: null, signedAt: null }, user);
        await save(n, true);
      }
      const link = signLink(n.shareId);
      if (navigator.share && matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: `اتفاقية عدم إفصاح ${n.number}`, text: `رابط توقيع اتفاقية عدم الإفصاح مع PLAN C`, url: link }).catch(() => {});
      } else toast(await copyText(link) ? "تم نسخ رابط التوقيع" : "انسخ الرابط من الخانة");
    } finally { setBusy(""); }
  }
  async function unlock() {
    const next = { ...nda, sign: { ...nda.sign, client: { ...BLANK } } };
    await save(next, true);
    if (nda.shareId) {
      const sh = await get("ndaShares", nda.shareId);
      await put("ndaShares", { ...sh, clientSig: null, signedAt: null, doc: shareCopy(next), theme }, user);
    }
    toast("تم حذف توقيع العميل وفتح التعديل");
  }
  async function del() {
    await remove("ndas", id);
    if (nda.shareId) await remove("ndaShares", nda.shareId);
    toast("تم حذف الاتفاقية");
    nav("/ndas");
  }
  const exportPDF = () => downloadNda(nda, theme).then(() => toast("تم تصدير ملف PDF"), () => toast("تعذر إنشاء ملف PDF. حاول مرة أخرى.", "error"));
  async function sharePDF() {
    setBusy("pdf");
    try {
      const r = await shareNda(nda, theme);
      if (r === "downloaded") toast("تم تحميل ملف PDF، أرسله للطرفين");
    } catch { toast("تعذر إنشاء ملف PDF. حاول مرة أخرى.", "error"); } finally { setBusy(""); }
  }

  const link = nda.shareId ? signLink(nda.shareId) : "";
  const waText = encodeURIComponent(`مرحبا، هذا رابط مراجعة وتوقيع اتفاقية عدم الإفصاح مع PLAN C (${nda.number}):\n${link}`);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>اتفاقية عدم إفصاح <span className={`badge st-${st.cls}`} style={{ fontSize: 13 }}>{st.label}</span></h1>
          <div className="sub"><span dir="ltr">{nda.number}</span> · {nda.client?.name || "بدون طرف ثان"}</div>
        </div>
        <div className="row editor-actions">
          <button className="lq primary" onClick={exportPDF}>تصدير PDF</button>
          <button className="lq" disabled={busy === "pdf"} onClick={sharePDF}>مشاركة PDF</button>
          <ConfirmButton onConfirm={del}>حذف</ConfirmButton>
        </div>
      </div>

      <div className="tabs viewswitch">
        <button className={`tab${view === "edit" ? " on" : ""}`} onClick={() => setView("edit")}>تعديل</button>
        <button className={`tab${view === "preview" ? " on" : ""}`} onClick={() => setView("preview")}>معاينة</button>
      </div>

      <div className="editor" data-view={view}>
        <div className="edit-col">
          {locked && (
            <div className="card warn" role="status" style={{ display: "grid", gap: 10, fontSize: 14 }}>
              وقّع العميل على هذه الاتفاقية، لذلك أُقفل التعديل حتى لا تتغير البنود بعد التوقيع.
              <div className="row"><ConfirmButton className="lq sm" ask="اضغط مرة أخرى: سيُحذف توقيع العميل" onConfirm={unlock}>فتح التعديل</ConfirmButton></div>
            </div>
          )}
          {!locked && gaps.length > 0 && <div className="card warn" role="status" style={{ fontSize: 13 }}>ينقص الاتفاقية: {gaps.join("، ")}.</div>}

          <fieldset className="plain" disabled={locked}>
            <div className="card grid g2">
              <label className="f">رقم الاتفاقية<input className="in" dir="ltr" value={nda.number} onChange={(e) => set({ number: e.target.value })} /></label>
              <label className="f">تاريخ الاتفاقية<input className="in" type="date" dir="ltr" value={nda.date} onChange={(e) => set({ date: e.target.value })} /></label>
              <label className="f">مدة السرية (بالسنوات)<input className="in" type="number" min="1" max="20" dir="ltr" value={nda.years} onChange={(e) => set({ years: e.target.value === "" ? "" : Number(e.target.value) })} /></label>
              <label className="f">مدينة التحرير والاختصاص القضائي<input className="in" value={nda.city || ""} onChange={(e) => set({ city: e.target.value })} /></label>
              <label className="f" style={{ gridColumn: "1 / -1" }}>الغرض من تبادل المعلومات
                <input className="in" placeholder="مثل: دراسة وتنفيذ حملة إطلاق منتج جديد" value={nda.purpose || ""} onChange={(e) => set({ purpose: e.target.value })} />
              </label>
            </div>

            <div className="card grid">
              <b>الطرف الأول: PLAN C</b>
              <div className="grid g2">
                <label className="f">اسم المنشأة<input className="in" value={nda.planc.name} onChange={(e) => setParty("planc", { name: e.target.value })} /></label>
                <label className="f">السجل التجاري<input className="in" dir="ltr" value={nda.planc.cr || ""} onChange={(e) => setParty("planc", { cr: e.target.value })} /></label>
                <label className="f" style={{ gridColumn: "1 / -1" }}>العنوان الوطني<input className="in" value={nda.planc.address || ""} onChange={(e) => setParty("planc", { address: e.target.value })} /></label>
              </div>
              <div className="row">
                <button type="button" className="lq sm" disabled={!seller} onClick={() => setParty("planc", { name: seller.name || "PLAN C", cr: seller.cr || "", address: nationalAddress(seller) })}>تحديث من لوحة التحكم</button>
                <span className="sub" style={{ fontSize: 13 }}>من لوحة التحكم &gt; بيانات الفواتير.</span>
              </div>
            </div>

            <div className="card grid">
              <b>الطرف الثاني: العميل</b>
              <div className="tabs" role="radiogroup" aria-label="نوع الطرف الثاني">
                {CLIENT_KINDS.map((k) => (
                  <button type="button" key={k.id} role="radio" aria-checked={client.kind === k.id} className={`tab${client.kind === k.id ? " on" : ""}`} onClick={() => setParty("client", { kind: k.id })}>{k.label}</button>
                ))}
              </div>
              {client.kind === "company" && (
                <div className="row" style={{ gap: 8 }}>
                  <span className="sub" style={{ fontSize: 13 }}>تعبئة من ملف PDF:</span>
                  <DocButtons kinds={["cr"]} current={client} keys={["name", "cr"]} onPatch={(p) => setParty("client", p)} />
                </div>
              )}
              <div className="grid g2">
                <label className="f">{person ? "الاسم الكامل كما في " + (client.kind === "resident" ? "الإقامة" : "الهوية") : "اسم المنشأة كما في السجل التجاري"}
                  <input className="in" list="nda-clients" value={client.name} onChange={(e) => clientName(e.target.value)} />
                  <datalist id="nda-clients">{(clients || []).map((c) => <option key={c.id} value={c.name} />)}</datalist>
                </label>
                {client.kind === "company" && <>
                  <label className="f">رقم السجل التجاري<input className="in" dir="ltr" value={client.cr || ""} onChange={(e) => setParty("client", { cr: e.target.value })} /></label>
                  <label className="f">يمثلها<input className="in" value={client.rep || ""} onChange={(e) => setParty("client", { rep: e.target.value })} /></label>
                  <label className="f">الصفة<input className="in" placeholder="مثل: المدير العام" value={client.title || ""} onChange={(e) => setParty("client", { title: e.target.value })} /></label>
                </>}
                {client.kind === "resident" && <>
                  <label className="f">رقم الإقامة<input className="in" dir="ltr" inputMode="numeric" maxLength={10} value={client.iqama || ""} onChange={(e) => setParty("client", { iqama: e.target.value.replace(/\D/g, "") })} /></label>
                  <label className="f">الجنسية<input className="in" value={client.nationality || ""} onChange={(e) => setParty("client", { nationality: e.target.value })} /></label>
                  <label className="f">تاريخ انتهاء الإقامة (اختياري)<input className="in" type="date" dir="ltr" value={client.iqamaExpiry || ""} onChange={(e) => setParty("client", { iqamaExpiry: e.target.value })} /></label>
                </>}
                {client.kind === "citizen" && (
                  <label className="f">رقم الهوية الوطنية<input className="in" dir="ltr" inputMode="numeric" maxLength={10} value={client.nid || ""} onChange={(e) => setParty("client", { nid: e.target.value.replace(/\D/g, "") })} /></label>
                )}
                <label className="f">البريد الإلكتروني<input className="in" type="email" dir="ltr" value={client.email || ""} onChange={(e) => setParty("client", { email: e.target.value })} /></label>
                <label className="f">الجوال<input className="in" type="tel" dir="ltr" value={client.phone || ""} onChange={(e) => setParty("client", { phone: e.target.value })} /></label>
                <label className="f" style={{ gridColumn: "1 / -1" }}>{person ? "العنوان" : "العنوان الوطني"}<input className="in" value={client.address || ""} onChange={(e) => setParty("client", { address: e.target.value })} /></label>
              </div>
            </div>

            <div className="card grid">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <b>البنود ({nda.clauses.length})</b>
                <ConfirmButton className="lq sm" ask="اضغط مرة أخرى للاستعادة" onConfirm={() => set({ clauses: DEFAULT_CLAUSES.map((c) => ({ id: uid(), ...c })) }, true)}>استعادة البنود الافتراضية</ConfirmButton>
              </div>
              <span className="sub" style={{ fontSize: 13 }}>تُستبدل في النص تلقائيا: {"{{purpose}}"} بالغرض، {"{{years}}"} بمدة السرية، {"{{city}}"} بالمدينة.</span>
              {nda.clauses.map((c, i) => (
                <div className="block" key={c.id || i} style={{ display: "grid", gap: 8 }}>
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <span className="sub" style={{ fontSize: 13 }}>{clauseLabel(i)}</span>
                    <div className="row" style={{ gap: 6 }}>
                      <button type="button" className="lq sm" aria-label="تحريك البند للأعلى" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                      <button type="button" className="lq sm" aria-label="تحريك البند للأسفل" disabled={i === nda.clauses.length - 1} onClick={() => move(i, 1)}>↓</button>
                      <ConfirmButton className="lq sm danger" aria-label="حذف البند" onConfirm={() => set({ clauses: nda.clauses.filter((_, j) => j !== i) }, true)}>حذف</ConfirmButton>
                    </div>
                  </div>
                  <input className="in" placeholder="عنوان البند" aria-label="عنوان البند" value={c.title} onChange={(e) => setClause(i, { title: e.target.value })} />
                  <textarea className="in" rows={4} placeholder="نص البند" aria-label="نص البند" value={c.text} onChange={(e) => setClause(i, { text: e.target.value })} />
                </div>
              ))}
              <div className="row">
                <button type="button" className="lq sm" onClick={() => set({ clauses: [...nda.clauses, { id: uid(), title: "", text: "" }] })}>+ إضافة بند</button>
              </div>
            </div>

            <div className="card grid">
              <b>التوقيع</b>
              <div className="grid g2 sig-grid">
                {[["planc", "الطرف الأول: PLAN C"], ["client", "الطرف الثاني: العميل"]].map(([who, label]) => {
                  const s = nda.sign?.[who] || BLANK;
                  return (
                    <div className="block" key={who} style={{ display: "grid", gap: 8 }}>
                      <b style={{ fontSize: 14 }}>{label}</b>
                      <div className="grid g2">
                        <label className="f">الاسم<input className="in" value={s.name} placeholder={who === "client" ? (person ? client.name : client.rep) : ""} onChange={(e) => setSig(who, { name: e.target.value })} /></label>
                        {!(who === "client" && person) && <label className="f">الصفة<input className="in" value={s.title} placeholder={who === "client" ? client.title : "مثل: المدير العام"} onChange={(e) => setSig(who, { title: e.target.value })} /></label>}
                        <label className="f">التاريخ<input className="in" type="date" dir="ltr" value={s.date} onChange={(e) => setSig(who, { date: e.target.value })} /></label>
                      </div>
                      <SignaturePad value={s} disabled={locked} onChange={(v) => signAs(who, v)} />
                      {who === "client" && !signed(s) && <span className="sub" style={{ fontSize: 12 }}>يمكن للعميل التوقيع هنا على نفس الجهاز، أو عبر رابط التوقيع بالأسفل.</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          </fieldset>

          <div className="card grid">
            <b>مشاركة الاتفاقية مع الطرفين</b>
            <span className="sub" style={{ fontSize: 13 }}>
              رابط التوقيع يفتح الاتفاقية للعميل دون حساب، ليراجعها ويوقّع عليها من جواله، ثم يصل توقيعه هنا تلقائيا.
              بعد توقيع الطرفين أرسل ملف PDF الموقّع للطرفين.
            </span>
            {link && <input className="in" dir="ltr" readOnly value={link} aria-label="رابط التوقيع" onFocus={(e) => e.target.select()} />}
            <div className="row" style={{ gap: 8 }}>
              <button className="lq sm primary" disabled={busy === "link" || locked} onClick={makeLink}>{link ? "نسخ أو مشاركة رابط التوقيع" : "إنشاء رابط توقيع للعميل"}</button>
              {link && !locked && <a className="lq sm" href={`https://wa.me/${(nda.client.phone || "").replace(/\D/g, "")}?text=${waText}`} target="_blank" rel="noreferrer">إرسال الرابط عبر واتساب</a>}
              {link && !locked && <button className="lq sm" onClick={() => pull(nda)}>تحديث حالة التوقيع</button>}
              <button className="lq sm" disabled={busy === "pdf"} onClick={sharePDF}>مشاركة ملف PDF</button>
              {nda.client.email && <a className="lq sm" href={`mailto:${nda.client.email}?subject=${encodeURIComponent(`اتفاقية عدم إفصاح ${nda.number}`)}&body=${encodeURIComponent(link ? `رابط مراجعة وتوقيع الاتفاقية:\n${link}` : "مرفق ملف الاتفاقية.")}`}>إرسال بالبريد</a>}
            </div>
          </div>
          <div className="sub" role="status">{saved}</div>
        </div>

        <div className="preview">
          {pdf.error && <div className="err">{pdf.error}</div>}
          <Preview blob={pdf.blob} />
        </div>
      </div>
    </div>
  );
}
