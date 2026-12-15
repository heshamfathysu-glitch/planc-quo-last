// Admin > المحاسب الغبي: change what the chat says (settings/accountantFlow)
// without code, and see or clear what it learned.
import { useEffect, useState } from "react";
import { useSetting, setSetting, list, remove } from "../lib/store.js";
import { toast, ConfirmButton } from "../ui.jsx";
import { FLOW_TEXTS } from "../data/accountantFlow.js";
import { loadMemory, clearMemory, emptyMemory } from "../lib/accountantMemory.js";

export default function AccountantAdmin() {
  const saved = useSetting("accountantFlow", null);
  const [texts, setTexts] = useState(null);
  const [mem, setMem] = useState(null);
  useEffect(() => { if (saved !== undefined && texts === null) setTexts(saved?.texts || {}); }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadMemory({ list }).then(setMem, () => setMem(emptyMemory())); }, []);
  const t = texts || {};
  const changed = Object.keys(t).filter((k) => t[k]).length;
  const save = async () => {
    const clean = Object.fromEntries(Object.entries(t).filter(([, v]) => v && v.trim()));
    await setSetting("accountantFlow", { v: 1, texts: clean });
    toast("تم حفظ نصوص المحاسب الغبي");
  };
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="card" style={{ display: "grid", gap: 10 }}>
        <h3 style={{ margin: 0 }}>ما تعلمه المحاسب الغبي</h3>
        {!mem ? <span className="sub">لحظة…</span> : (
          <div className="sub">
            {Object.keys(mem.words).length} كلمات · {Object.keys(mem.clients).length} عملاء لهم أسعار وتفضيلات · {mem.services.length} خدمات أضيفت في الشات.
            يمكن تعديلها أو حذفها واحدة واحدة من الشات نفسه: «🧠 ما تعلمته».
          </div>
        )}
        <div><ConfirmButton onConfirm={async () => { setMem(await clearMemory({ list, remove }, mem || emptyMemory())); toast("تم مسح ما تعلمه"); }}>امسح كل ما تعلمه</ConfirmButton></div>
      </div>
      <div className="card" style={{ display: "grid", gap: 12 }}>
        <h3 style={{ margin: 0 }}>نصوص الرسائل</h3>
        <p className="sub" style={{ margin: 0 }}>اترك الخانة فارغة لاستخدام النص الأصلي. الكلمات بين {"{ }"} تُملأ تلقائيا، فأبقها كما هي.</p>
        {FLOW_TEXTS.map(({ id, say }) => (
          <label key={id} style={{ display: "grid", gap: 4 }}>
            <span className="sub" dir="ltr" style={{ textAlign: "end", fontFamily: "Plex Mono, monospace", fontSize: 12 }}>{id}</span>
            <textarea rows={Math.min(4, say.split("\n").length + 1)} value={t[id] || ""} placeholder={say} onChange={(e) => setTexts({ ...t, [id]: e.target.value })} />
          </label>
        ))}
        <div className="row" style={{ gap: 10 }}>
          <button className="lq primary" onClick={save}>حفظ النصوص{changed ? ` (${changed} معدلة)` : ""}</button>
          <button className="lq" onClick={() => setTexts({})}>إرجاع كل النصوص الأصلية</button>
        </div>
      </div>
    </div>
  );
}
