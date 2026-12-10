// «المحاسب الغبي»: a WhatsApp-style chat that makes and edits invoices and
// quotes by asking questions with buttons. No AI: the conversation is in
// src/data/accountantFlow.js and runs in src/lib/accountant.js.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { list, get, put, remove, getSetting } from "../lib/store.js";
import { toast } from "../ui.jsx";
import { openInClaude } from "../lib/claude.js";
import { accountantFlow } from "../data/accountantFlow.js";
import { start, reply, back, rewind, enter } from "../lib/accountant.js";
import { loadMemory, emptyMemory } from "../lib/accountantMemory.js";
import { readQuoteKeywords } from "../lib/quoteEmbed.js";

const KEEP = 120; // messages kept in the browser

// a file sent in the chat: a quote from the app, an invoice (ours exactly,
// others from the text), or something only Claude can read
async function readFile(file) {
  const isPdf = /pdf$/i.test(file.type) || /\.pdf$/i.test(file.name);
  if (!isPdf) return { kind: "image" };
  const { pdfjs } = await import("../lib/pdfjs.js");
  const lib = await pdfjs();
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    const meta = await doc.getMetadata().catch(() => null);
    const q = readQuoteKeywords(meta?.info?.Keywords);
    if (q) return { kind: "quote", data: q };
  } catch {
    throw new Error("تعذر فتح الملف. تأكد أنه ملف PDF سليم وغير محمي بكلمة مرور.");
  } finally {
    task.destroy();
  }
  const { readInvoicePdf } = await import("../lib/invoiceImport.js");
  const found = await readInvoicePdf(file);
  return found ? { kind: "invoice", found } : { kind: "unknown" };
}

function Card({ card }) {
  return (
    <div className="acc-card">
      {card.title && <div className="acc-card-title">{card.file ? "📄 " : ""}{card.title}</div>}
      <table>
        <tbody>
          {(card.rows || []).map(([k, v], i) => (
            <tr key={i}><th>{k}</th><td dir={/^[\d\s/:.,-]+$/.test(String(v)) ? "ltr" : undefined}>{v}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Chat() {
  const { user } = useAuth();
  const nav = useNavigate();
  const KEY = `planc:chat:${user.uid || "me"}`;
  const env = useRef(null);
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState([]);
  const scroller = useRef(null);
  const fileIn = useRef(null);

  // everything the chat needs: settings, lists and what it learned
  useEffect(() => {
    let on = true;
    (async () => {
      const [pricing, packages, seller, theme, terms, texts, clients, invoices, quotes, mem] = await Promise.all([
        getSetting("pricing", null), getSetting("packages", null), getSetting("seller", null), getSetting("theme", null),
        getSetting("terms", null), getSetting("accountantFlow", null),
        list("clients"), list("invoices"), list("quotes"),
        loadMemory({ list }).catch(() => emptyMemory()),
      ]);
      const e = {
        user, pricing, packages, seller, theme, terms, mem,
        texts: texts?.texts || {},
        clients: clients || [], invoices: invoices || [], quotes: quotes || [],
        db: { list, get, put: (col, o, u) => put(col, o, u || user), remove },
        async refresh(col) { e[col] = (await list(col)) || []; },
        act: {
          open: (path) => nav(path),
          readFile,
          async invoicePdf(inv) { const { downloadInvoice } = await import("../pdf/render.js"); await downloadInvoice(inv, e.theme); },
          async collectionPdf(inv, i) { const { downloadCollection } = await import("../pdf/render.js"); await downloadCollection(inv, i, e.theme); },
          async quotePdf(q) { const { downloadQuote } = await import("../pdf/render.js"); await downloadQuote(q.data, e.pricing || { services: {} }, e.theme, { seller: e.seller }); },
        },
      };
      env.current = e;
      let s = null;
      try { s = JSON.parse(localStorage.getItem(KEY)); } catch { /* none */ }
      if (!s?.step || !accountantFlow.steps[s.step] || accountantFlow.steps[s.step].run) s = await start(accountantFlow, e);
      if (on) setState(s);
    })().catch((err) => toast(String(err?.message || err), "error"));
    return () => { on = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!state) return;
    const keep = { ...state, msgs: state.msgs.slice(-KEEP) };
    // a trimmed history can no longer be rewound past its start
    const cut = state.msgs.length - keep.msgs.length;
    keep.hist = state.hist.filter((h) => h.at >= cut).map((h) => ({ ...h, at: h.at - cut }));
    try { localStorage.setItem(KEY, JSON.stringify(keep)); } catch { /* full */ }
    requestAnimationFrame(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }));
  }, [state, KEY]);

  async function run(fn) {
    if (busy || !env.current) return;
    setBusy(true);
    try { setState(await fn()); } catch (e) { toast(String(e?.message || e), "error"); } finally { setBusy(false); setPicked([]); }
  }
  const send = (input) => run(() => reply(accountantFlow, state, input, env.current));
  const sendText = () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    send({ text: t });
  };
  const restart = () => run(async () => {
    localStorage.removeItem(KEY);
    const s = { step: null, ctx: {}, msgs: [], hist: [] };
    return enter(accountantFlow, s, accountantFlow.start, env.current);
  });

  if (!state) return <div className="empty">لحظة… المحاسب الغبي يجهز نفسه 😎</div>;

  const last = [...state.msgs].reverse().find((m) => m.from === "bot" && m.step);
  const active = last && last.step === state.step ? last : null;
  const editable = new Set(state.hist.map((h) => h.at));
  const multi = active?.input === "multi";
  const choose = (o) => {
    if (busy) return;
    if (multi && !o.now) { setPicked((p) => (p.includes(o.value) ? p.filter((x) => x !== o.value) : [...p, o.value])); return; }
    if (o.claude) openInClaude(o.claude, { attach: "أرفق الملف في Claude ثم انسخ رده." });
    send({ value: o.value });
  };

  return (
    <div className="acc">
      <header className="acc-head">
        <div className="acc-avatar" aria-hidden="true">😎</div>
        <div className="acc-who">
          <strong>المحاسب الغبي</strong>
          <small>{busy ? "يكتب…" : "متصل · بدون ذكاء اصطناعي"}</small>
        </div>
        <button className="acc-hbtn" onClick={() => run(() => back(accountantFlow, state, env.current))} disabled={busy || !state.hist.length} title="رجوع خطوة">↩️ رجوع</button>
        <button className="acc-hbtn" onClick={restart} disabled={busy} title="محادثة جديدة">🆕 جديدة</button>
      </header>

      <div className="acc-body" ref={scroller} aria-live="polite">
        {state.msgs.map((m, i) => (
          <div key={m.id} className={`acc-row ${m.from}`}>
            {(m.text || m.card) && (
              <div className={`acc-bubble ${m.from}`}>
                {m.text && <div className="acc-text">{m.text}</div>}
                {m.card && <Card card={m.card} />}
                {m.from === "me" && editable.has(i) && (
                  <button className="acc-edit" onClick={() => run(() => rewind(accountantFlow, state, m.id, env.current))} disabled={busy} title="عدّل هذه الإجابة" aria-label="عدّل هذه الإجابة">✏️</button>
                )}
                <span className="acc-time">{m.at || ""}</span>
              </div>
            )}
          </div>
        ))}
        {busy && <div className="acc-row bot"><div className="acc-bubble bot acc-typing"><i /><i /><i /></div></div>}
      </div>

      {active?.options?.length > 0 && (
        <div className="acc-options" role="group" aria-label="الخيارات">
          {active.options.map((o) => (
            <button key={String(o.value)} className={`acc-opt${picked.includes(o.value) ? " on" : ""}`} onClick={() => choose(o)} disabled={busy}>{o.label}</button>
          ))}
          {multi && <button className="acc-opt done" disabled={busy || !picked.length} onClick={() => send({ values: picked })}>✓ تم ({picked.length})</button>}
        </div>
      )}

      <form className="acc-input" onSubmit={(e) => { e.preventDefault(); sendText(); }}>
        <button type="button" className="acc-attach" onClick={() => fileIn.current?.click()} disabled={busy} aria-label="أرفق ملف" title="أرفق ملف أو صورة">📎</button>
        <input ref={fileIn} type="file" accept="application/pdf,.pdf,image/*" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          if (active?.input !== "file") {
            // a file sent at any other moment: go to the file step first
            run(async () => {
              const s = { ...state, ctx: { ...state.ctx, doc: state.ctx.doc || "invoice", mode: "learn" } };
              const at = await enter(accountantFlow, { ...s, msgs: [...s.msgs] }, "file.ask", env.current);
              return reply(accountantFlow, at, { file: f }, env.current);
            });
          } else send({ file: f });
        }} />
        <input className="acc-field" value={text} onChange={(e) => setText(e.target.value)} placeholder={active?.placeholder || "اكتب رسالة"} disabled={busy} dir="auto" />
        <button type="submit" className="acc-send" disabled={busy || !text.trim()} aria-label="إرسال">➤</button>
      </form>
    </div>
  );
}
