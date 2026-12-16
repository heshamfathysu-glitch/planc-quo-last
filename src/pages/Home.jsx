import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { createDraft } from "../lib/newQuote.js";
import { createNda } from "../lib/newNda.js";

// The home page: create a quote, with the invoice and NDA buttons under it
// (plus the finance board for admins);
// everything else is in the nav.
export default function Home() {
  const nav = useNavigate();
  const { user, isAdmin } = useAuth();
  const [pressed, setPressed] = useState("");

  async function start() {
    if (pressed) return;
    setPressed("quote");
    try {
      // let the colour layers play while the draft is created
      const [q] = await Promise.all([createDraft(user), new Promise((r) => setTimeout(r, 380))]);
      nav(`/new/${q.id}`);
    } catch {
      setPressed("");
    }
  }

  async function nda() {
    if (pressed) return;
    setPressed("nda");
    try { nav(`/nda/${(await createNda(user)).id}`); } catch { setPressed(""); }
  }

  return (
    <section className="hero home-start">
      <h1 className="sr-only">الرئيسية</h1>
      <div className="home-actions">
        <button className={`lq primary xl start-btn${pressed === "quote" ? " pressed" : ""}`} onClick={start}>
          إنشاء عرض سعر سريع
        </button>
        <button className="lq xl" disabled={!!pressed} onClick={() => nav("/invoices")}>
          إصدار فاتورة
        </button>
        <button className="lq xl" disabled={!!pressed} onClick={nda}>
          {pressed === "nda" ? "جار الإنشاء..." : "إنشاء ملف NDA"}
        </button>
        {isAdmin && (
          <button className="lq navy xl" disabled={!!pressed} onClick={() => nav("/finance")}>
            اللوحة المالية
          </button>
        )}
      </div>
    </section>
  );
}
