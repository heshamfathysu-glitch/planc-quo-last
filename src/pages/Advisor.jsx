// المستشار المالي: المحاسب القانوني، المحامي، المدقق، ومحاكاة قضية. Each question opens in
// Claude on the user's own subscription with the role's instructions and the
// app data the person ticked; the reply can be pasted back and kept here.
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../auth.jsx";
import { put, remove, useCollection, getSetting } from "../lib/store.js";
import { ROLES, roleOf, DATA_SOURCES, buildPrompt, COURT, COURT_MODES, buildCourtPrompt, caseClients } from "../lib/advisor.js";
import { openInClaude, copyText } from "../lib/claude.js";
import { toast, ConfirmButton } from "../ui.jsx";

export default function Advisor() {
  const { user } = useAuth();
  const [role, setRole] = useState(ROLES[0].id);
  const [question, setQuestion] = useState("");
  const [picks, setPicks] = useState(ROLES[0].data);
  const [answer, setAnswer] = useState("");
  const [asked, setAsked] = useState("");
  const [preview, setPreview] = useState(false);
  const [seller, setSeller] = useState(null);
  const [invoices] = useCollection("invoices");
  const [clients] = useCollection("clients");
  const [quotes] = useCollection("quotes");
  const [ndas] = useCollection("ndas");
  const [notes] = useCollection("advisorNotes");
  const court = role === COURT.id;
  const r = court ? COURT : roleOf(role);
  // محاكاة قضية
  const [client, setClient] = useState("");
  const [claim, setClaim] = useState("");
  const [mode, setMode] = useState("full");
  const names = useMemo(() => caseClients({ clients, quotes, invoices }), [clients, quotes, invoices]);

  useEffect(() => { getSetting("seller", null).then(setSeller).catch(() => {}); }, []);

  const counts = { invoices: invoices?.length || 0, clients: clients?.length || 0, quotes: quotes?.length || 0 };
  const prompt = useMemo(() => {
    if (!question.trim()) return "";
    if (court) return buildCourtPrompt({ client, dispute: question, claim, mode, seller, data: { invoices, clients, quotes, ndas } });
    return buildPrompt({ role, question, picks, seller, data: { invoices, clients, quotes } });
  }, [court, role, question, picks, seller, invoices, clients, quotes, ndas, client, claim, mode]);
  const mine = (notes || []).filter((n) => n.role === role).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));

  function switchRole(id) {
    setRole(id); setPicks(id === COURT.id ? [] : roleOf(id).data); setQuestion(""); setAnswer(""); setAsked(""); setPreview(false);
  }
  const toggle = (id) => setPicks((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  function ask() {
    if (!prompt) return toast(court ? "اكتب وقائع النزاع أولا" : "اكتب سؤالك أولا", "error");
    const mlabel = COURT_MODES.find((m) => m.id === mode)?.label || "";
    setAsked(court ? `${client || "بدون عميل"} · ${mlabel}: ${question.trim().slice(0, 120)}` : question.trim());
    openInClaude(prompt, { attach: role === "lawyer" || court ? "يمكنك إرفاق العقد أو المحادثات أو أي مستند في Claude قبل الإرسال." : "" });
  }

  async function save() {
    const q = asked || question.trim();
    if (!answer.trim()) return;
    await put("advisorNotes", { role, question: q, answer: answer.trim() }, user);
    setAnswer(""); setAsked(""); setQuestion("");
    toast("تم حفظ الرد");
  }

  return (
    <div className="advisor">
      <div className="page-head"><h1>المستشار المالي</h1><span className="eyebrow-en" dir="ltr">FINANCIAL ADVISOR</span></div>
      <div className="tabs" style={{ marginBottom: 20 }}>
        {[...ROLES, COURT].map((x) => <button key={x.id} className={`tab${role === x.id ? " on" : ""}`} onClick={() => switchRole(x.id)}>{x.label}</button>)}
      </div>

      <div className="card grid" style={{ gap: 16, marginBottom: 16 }}>
        <div className="role-intro">
          <b>{r.label} <span className="eyebrow-en" dir="ltr">{r.en}</span></b>
          <span className="sub">{r.intro}</span>
        </div>
        {court ? (
          <div className="grid g2">
            <label className="f">العميل
              <input className="in" list="court-clients" value={client} onChange={(e) => setClient(e.target.value)} placeholder="اختر أو اكتب اسم العميل" />
              <datalist id="court-clients">{names.map((n) => <option key={n} value={n} />)}</datalist>
            </label>
            <label className="f">نوع المحاكاة
              <select className="in" value={mode} onChange={(e) => setMode(e.target.value)}>
                {COURT_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
            <label className="f" style={{ gridColumn: "1 / -1" }}>وقائع النزاع
              <textarea className="in" rows={6} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="ماذا حدث؟ ما الذي اتُفق عليه، وما الذي سُلّم، وما سبب الخلاف، ومتى؟" />
            </label>
            <label className="f" style={{ gridColumn: "1 / -1" }}>ما الذي تطالب به PLAN C؟ (اختياري)
              <input className="in" value={claim} onChange={(e) => setClaim(e.target.value)} placeholder="مثل: سداد المتبقي 12,000 ر.س، أو رفض طلب استرداد الدفعة الأولى" />
            </label>
            <span className="sub" style={{ gridColumn: "1 / -1", fontSize: 13 }}>
              {client ? "يُرفق تلقائيا ملف العميل: عروض الأسعار بشروطها، والفواتير والدفعات، واتفاقيات عدم الإفصاح." : "اختر العميل ليُرفق ملفه من التطبيق تلقائيا."}
            </span>
          </div>
        ) : (
        <>
        <div className="examples">
          {r.examples.map((e) => <button key={e} type="button" className="lq sm" onClick={() => setQuestion(e)}>{e}</button>)}
        </div>
        <label className="f">سؤالك
          <textarea className="in" rows={4} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="اكتب سؤالك هنا..." />
        </label>
        <div className="grid" style={{ gap: 8 }}>
          <span className="sub" style={{ fontSize: 13 }}>أرفق مع السؤال ملخص بياناتي من التطبيق:</span>
          <div className="data-picks">
            {DATA_SOURCES.map((d) => (
              <label key={d.id}><input type="checkbox" checked={picks.includes(d.id)} onChange={() => toggle(d.id)} />{d.label} ({counts[d.id]})</label>
            ))}
          </div>
        </div>
        </>
        )}
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="lq primary" onClick={ask}>{court ? "ابدأ المحاكاة في Claude" : "اسأل في Claude"}</button>
          <button type="button" className="lq" disabled={!prompt} onClick={async () => toast((await copyText(prompt)) ? "تم نسخ الرسالة" : "تعذر النسخ", "ok")}>نسخ الرسالة فقط</button>
          <button type="button" className="lq" disabled={!prompt} onClick={() => setPreview((v) => !v)}>{preview ? "إخفاء الرسالة" : "معاينة الرسالة"}</button>
        </div>
        {preview && prompt && <pre className="in" style={{ whiteSpace: "pre-wrap", maxHeight: 320, overflow: "auto", fontSize: 12, fontFamily: "inherit", lineHeight: 1.7 }} dir="auto">{prompt}</pre>}
        <p className="sub" style={{ fontSize: 12 }}>يفتح Claude باشتراكك بدون تكلفة إضافية، والرسالة تُنسخ أيضا لتلصقها إن كانت طويلة. {court ? "المحاكاة تدريبية ولا تغني عن محام مرخص." : "الرد رأي مساعد ولا يغني عن مختص مرخص."}</p>
      </div>

      <div className="card grid" style={{ gap: 12, marginBottom: 16 }}>
        <b>حفظ رد Claude</b>
        {asked && <span className="sub">السؤال: {asked}</span>}
        <textarea className="in" rows={5} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="الصق رد Claude هنا لتحتفظ به..." />
        <div className="row"><button type="button" className="lq primary" disabled={!answer.trim()} onClick={save}>حفظ الرد</button></div>
      </div>

      <div className="card grid" style={{ gap: 12 }}>
        <b>الردود المحفوظة ({mine.length})</b>
        {!mine.length && <div className="sub">لا توجد ردود محفوظة لـ{r.label} بعد.</div>}
        {mine.map((n) => (
          <details key={n.id} className="note">
            <summary><b>{n.question || "بدون سؤال"}</b> <span className="sub" style={{ fontSize: 12 }}>{(n.createdAt || "").slice(0, 10)}{n.createdBy ? ` · ${n.createdBy}` : ""}</span></summary>
            <div className="answer" dir="auto">{n.answer}</div>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="lq sm" onClick={async () => toast((await copyText(n.answer)) ? "تم النسخ" : "تعذر النسخ")}>نسخ</button>
              <ConfirmButton className="lq sm danger" onConfirm={async () => { await remove("advisorNotes", n.id); toast("تم الحذف"); }}>حذف</ConfirmButton>
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}
