import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Registry from "./Registry.jsx";
import Calendar from "./Calendar.jsx";
import { Photographers } from "./ClientFile.jsx";
import { useAuth } from "../auth.jsx";
import { useCollection } from "../lib/store.js";
import { CLIENT_TYPES, SECTORS } from "../data/catalog.js";
import { allAppointments, upcoming, todayIso, arDate, apptLabel, paymentTotals, photographerList } from "../lib/clients.js";
import { money, Contact } from "../ui.jsx";

const FIELDS = [
  { key: "name", label: "الاسم" },
  { key: "brand", label: "اسم البراند" },
  { key: "phone", label: "الجوال", ltr: true },
  { key: "location", label: "الموقع (عنوان أو رابط خرائط)" },
  { key: "code", label: "رمز العميل (لرقم العرض)", ltr: true },
  { key: "type", label: "التصنيف", options: CLIENT_TYPES },
  { key: "sector", label: "القطاع", options: SECTORS },
  { key: "contact", label: "الشخص المسؤول" },
  { key: "email", label: "البريد", ltr: true },
  { key: "city", label: "المدينة" },
  { key: "website", label: "الموقع الإلكتروني / الروابط", ltr: true },
  { key: "vat", label: "الرقم الضريبي", ltr: true },
  { key: "cr", label: "السجل التجاري", ltr: true },
  { key: "building", label: "رقم المبنى", ltr: true },
  { key: "street", label: "الشارع" },
  { key: "district", label: "الحي" },
  { key: "postal", label: "الرمز البريدي", ltr: true },
  { key: "notes", label: "ملاحظات", wide: true },
];

const lbl = (list, id) => list.find((x) => x.id === id)?.label || "—";

// every client's appointments on one calendar, and the next 30 days as a list
function Agenda({ clients }) {
  const nav = useNavigate();
  const [day, setDay] = useState(todayIso());
  const all = allAppointments(clients);
  const next = upcoming(clients, todayIso(), 30);
  const onDay = all.filter((a) => a.date === day);
  const list = day === todayIso() ? next : onDay;
  return (
    <section className="card agenda">
      <Calendar appts={all} selected={day} onPick={setDay} />
      <div className="grow">
        <h2>{day === todayIso() ? "المواعيد القادمة (30 يوما)" : `مواعيد ${arDate(day)}`}</h2>
        {!list.length ? <div className="empty sm">لا توجد مواعيد.</div> : (
          <ul className="cf-list appts">
            {list.map((a) => (
              <li key={a.clientId + a.id} className={a.done ? "done" : undefined}>
                <span className={`badge ${a.type === "shoot" ? "t-shoot" : "t-meet"}`}>{apptLabel(a.type)}</span>
                <div className="grow">
                  <b>{arDate(a.date)}{a.time && <> · <bdi dir="ltr">{a.time}</bdi></>}</b>
                  <div className="sub">{[a.clientName, a.place, a.photographer && `المصور: ${a.photographer.name}`].filter(Boolean).join(" · ")}</div>
                </div>
                <button className="lq sm" onClick={() => nav(`/client/${a.clientId}`)}>الملف</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export default function Clients() {
  const { user } = useAuth();
  const [quotes] = useCollection("quotes");
  const [clients] = useCollection("clients");
  const [photogs] = useCollection("photographers");
  const [showTeam, setShowTeam] = useState(false);
  const stats = (name) => {
    const qs = (quotes || []).filter((q) => q.data?.client === name);
    return { n: qs.length, won: qs.filter((q) => q.status === "approved").reduce((s, q) => s + (q.total || 0), 0) };
  };
  const nextOf = (r) => (r.appointments || []).filter((a) => a.date >= todayIso() && !a.done).sort((a, b) => a.date.localeCompare(b.date))[0];
  return (
    <Registry
      col="clients"
      title="العملاء"
      fields={FIELDS}
      fromFile
      link={(r) => `/client/${r.id}`}
      actions={<button className="lq sm" onClick={() => setShowTeam((s) => !s)}>المصورون</button>}
      top={(
        <>
          {showTeam && <section className="card" style={{ marginBottom: 16 }}><Photographers team={photographerList(photogs)} user={user} /></section>}
          <Agenda clients={clients} />
        </>
      )}
      columns={[
        { key: "name", label: "الاسم", render: (r) => <Link to={`/client/${r.id}`}>{r.name}{r.brand && r.brand !== r.name ? <span className="sub"> · {r.brand}</span> : null}</Link> },
        { key: "phone", label: "التواصل", wide: true, render: (r) => <Contact phone={r.phone} email={r.email} /> },
        { key: "type", label: "التصنيف", render: (r) => lbl(CLIENT_TYPES, r.type) },
        { key: "next", label: "الموعد القادم", render: (r) => { const a = nextOf(r); return a ? `${apptLabel(a.type)} · ${arDate(a.date)}` : "—"; } },
        { key: "due", label: "المتبقي", render: (r) => (r.agreed ? money(paymentTotals(r).remaining) : "—") },
      ]}
      extra={{ label: "العروض / المعتمد", render: (r) => { const s = stats(r.name); return `${s.n} / ${money(s.won)}`; } }}
    />
  );
}
