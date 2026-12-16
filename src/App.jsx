import { lazy, Suspense, useEffect, useState } from "react";
import { HashRouter, Routes, Route, NavLink, Link, useLocation, useNavigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth.jsx";
import { CLOUD } from "./lib/store.js";
import { Toaster, Loading, Footer } from "./ui.jsx";
import { createDraft } from "./lib/newQuote.js";
import { THEME, LOGO, BACKGROUND, SHOW_BACKGROUND, setTheme } from "./theme.js";
import NeatBackground from "./NeatBackground.jsx";
import SheetBell from "./SheetBell.jsx";
import Login, { AdminLogin } from "./pages/Login.jsx";
import Home from "./pages/Home.jsx";
import NotFound from "./pages/NotFound.jsx";

// heavier pages (PDF engine, admin tools) load on first visit. A tab opened
// before a new release asks for files that are gone: reload once to get them.
const page = (load) => lazy(() => load().then((m) => {
  sessionStorage.removeItem("planc:reloaded");
  return m;
}, (e) => {
  if (sessionStorage.getItem("planc:reloaded")) throw e;
  sessionStorage.setItem("planc:reloaded", "1");
  location.reload();
  return new Promise(() => {});
}));
const Wizard = page(() => import("./pages/Wizard.jsx"));
const Editor = page(() => import("./pages/Editor.jsx"));
const Quotes = page(() => import("./pages/Quotes.jsx"));
const Invoices = page(() => import("./pages/Invoices.jsx"));
const InvoiceEditor = page(() => import("./pages/InvoiceEditor.jsx"));
const Ndas = page(() => import("./pages/Ndas.jsx"));
const NdaEditor = page(() => import("./pages/NdaEditor.jsx"));
const NdaSign = page(() => import("./pages/NdaSign.jsx"));
const Clients = page(() => import("./pages/Clients.jsx"));
const Advisor = page(() => import("./pages/Advisor.jsx"));
const Chat = page(() => import("./pages/Chat.jsx"));
const ClientFile = page(() => import("./pages/ClientFile.jsx"));
const Companies = page(() => import("./pages/Companies.jsx"));
const Accounts = page(() => import("./pages/Accounts.jsx"));
const EntryEditor = page(() => import("./pages/EntryEditor.jsx"));
const Statement = page(() => import("./pages/Statement.jsx"));
const Dashboard = page(() => import("./pages/Dashboard.jsx"));
const Finance = page(() => import("./pages/Finance.jsx"));
const Admin = page(() => import("./pages/Admin.jsx"));

const TITLES = [
  ["/new/", "عرض سعر جديد"],
  ["/quote/", "تعديل عرض السعر"],
  ["/quotes", "سجل العروض"],
  ["/invoices", "الفواتير"],
  ["/invoice/", "تعديل الفاتورة"],
  ["/accounts", "الحسابات"],
  ["/entry/", "حركة حسابات"],
  ["/statement/", "كشف حساب"],
  ["/ndas", "اتفاقيات عدم الإفصاح"],
  ["/nda/", "اتفاقية عدم إفصاح"],
  ["/clients", "العملاء"],
  ["/client/", "ملف العميل"],
  ["/companies", "شركات التسويق والإنتاج"],
  ["/advisor", "المستشار المالي"],
  ["/chat", "المحاسب الغبي"],
  ["/dashboard", "ملخص العروض"],
  ["/finance", "اللوحة المالية"],
  ["/admin", "لوحة التحكم"],
];
const APP_TITLE = "عروض أسعار PLAN C";
function usePageTitle(pathname) {
  useEffect(() => {
    const hit = pathname === "/" ? null : TITLES.find(([p]) => pathname.startsWith(p));
    document.title = hit ? `${hit[1]} | ${APP_TITLE}` : pathname === "/" ? APP_TITLE : `الصفحة غير موجودة | ${APP_TITLE}`;
  }, [pathname]);
}

const Icon = ({ d }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const I = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  quotes: "M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5M9 13h6M9 17h6",
  plus: "M12 5v14M5 12h14",
  clients: "M16 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 20v-1a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  more: "M4 6h16M4 12h16M4 18h16",
  sun: "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  moon: "M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11",
};

// light / dark switch from the UI kit; each browser remembers its choice
function ThemeToggle() {
  const [theme, set] = useState(THEME);
  const dark = theme === "kit-dark";
  const flip = () => { const t = dark ? "kit-light" : "kit-dark"; setTheme(t); set(t); };
  return (
    <button className="lq sm icon theme-toggle" onClick={flip} aria-label={dark ? "الوضع الفاتح" : "الوضع الداكن"} title={dark ? "الوضع الفاتح" : "الوضع الداكن"}>
      <Icon d={dark ? I.sun : I.moon} />
    </button>
  );
}

function BottomNav({ user, logout, isAdmin }) {
  const nav = useNavigate();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  // close right away: the next page may still be loading in the background
  const close = () => setOpen(false);
  useEffect(close, [loc.pathname]);
  useEffect(() => {
    if (!open) return;
    const k = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  const inMore = ["/invoices", "/invoice/", "/accounts", "/entry/", "/statement/", "/ndas", "/nda/", "/companies", "/advisor", "/chat", "/dashboard", "/finance", "/admin"].some((p) => loc.pathname.startsWith(p));
  return (
    <>
      <nav className="bottomnav" aria-label="التنقل الرئيسي">
        <NavLink to="/" end><Icon d={I.home} />الرئيسية</NavLink>
        <NavLink to="/quotes"><Icon d={I.quotes} />العروض</NavLink>
        <button className="plus" aria-label="إنشاء عرض سعر جديد" onClick={async () => nav(`/new/${(await createDraft(user)).id}`)}>
          <span className="disc"><Icon d={I.plus} /></span>عرض جديد
        </button>
        <NavLink to="/clients"><Icon d={I.clients} />العملاء</NavLink>
        <button className={open || inMore ? "on" : ""} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}><Icon d={I.more} />المزيد</button>
      </nav>
      {open && (
        <>
          <div className="sheet-backdrop" onClick={() => setOpen(false)} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label="المزيد">
            <div className="grip" />
            <div className="user">{user.name}</div>
            <NavLink to="/invoices" onClick={close}>الفواتير</NavLink>
            <NavLink to="/accounts" onClick={close}>الحسابات (المدين والدائن)</NavLink>
            <NavLink to="/ndas" onClick={close}>اتفاقيات NDA</NavLink>
            <NavLink to="/companies" onClick={close}>شركات التسويق والإنتاج</NavLink>
            <NavLink to="/advisor" onClick={close}>المستشار المالي</NavLink>
            <NavLink to="/chat" onClick={close}>المحاسب الغبي 😎</NavLink>
            <NavLink to="/dashboard" onClick={close}>الملخص</NavLink>
            {isAdmin && <NavLink to="/finance" onClick={close}>اللوحة المالية</NavLink>}
            <NavLink to="/admin" onClick={close}>لوحة التحكم</NavLink>
            <button className="item danger" onClick={logout}>تسجيل الخروج</button>
          </div>
        </>
      )}
    </>
  );
}

function Shell({ children }) {
  const { user, logout, isAdmin } = useAuth();
  const loc = useLocation();
  const focus = loc.pathname.startsWith("/new/");
  usePageTitle(loc.pathname);
  return (
    <div className={`shell${focus ? " focus" : ""}`}>
      <header className="topbar">
        <Link to="/" aria-label="الصفحة الرئيسية"><img className="logo" src={LOGO} alt="PLAN C" width="69" height="32" /></Link>
        <nav aria-label="القائمة">
          <NavLink to="/" end>الرئيسية</NavLink>
          <NavLink to="/quotes">سجل العروض</NavLink>
          <NavLink to="/invoices">الفواتير</NavLink>
          <NavLink to="/accounts">الحسابات</NavLink>
          <NavLink to="/ndas">اتفاقيات NDA</NavLink>
          <NavLink to="/clients">العملاء</NavLink>
          <NavLink to="/companies">شركات التسويق والإنتاج</NavLink>
          <NavLink to="/advisor">المستشار المالي</NavLink>
          <NavLink to="/dashboard">الملخص</NavLink>
          <NavLink to="/admin">لوحة التحكم</NavLink>
        </nav>
        <div className="who">
          {!CLOUD && <span className="badge st-expired">وضع تجريبي</span>}
          {isAdmin && <SheetBell />}
          <span className="name">{user.name}</span>
          {THEME.startsWith("kit") && <ThemeToggle />}
          <button className="lq sm" onClick={logout}>خروج</button>
        </div>
      </header>
      <main id="main"><Suspense fallback={<Loading />}>{children}</Suspense><Footer /></main>
      {!focus && !loc.pathname.startsWith("/chat") && (
        <Link to="/chat" className="acc-fab" aria-label="المحاسب الغبي: فاتورة أو عرض سعر بالمحادثة" title="المحاسب الغبي 😎">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.6 0-3.1-.4-4.4-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2z" /></svg>
          <span>😎</span>
        </Link>
      )}
      <BottomNav user={user} logout={logout} isAdmin={isAdmin} />
      <Toaster />
    </div>
  );
}

// sign-in check; if it hangs, offer a way out instead of loading forever
function Starting() {
  const { logout } = useAuth();
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 12000); return () => clearTimeout(t); }, []);
  if (!slow) return <Loading />;
  return (
    <div className="empty" role="alert" style={{ display: "grid", gap: 14, justifyItems: "center" }}>
      التحميل يأخذ وقتا أطول من المعتاد. تأكد من الاتصال بالإنترنت ثم أعد المحاولة.
      <div className="row" style={{ gap: 10 }}>
        <button className="lq primary" onClick={() => location.reload()}>إعادة المحاولة</button>
        <button className="lq" onClick={() => Promise.resolve(logout()).finally(() => location.reload())}>تسجيل الخروج</button>
      </div>
    </div>
  );
}

function Gate() {
  const { user, isAdmin } = useAuth();
  const loc = useLocation();
  // the client's signing link opens without an account
  if (loc.pathname.startsWith("/sign/")) {
    return <Suspense fallback={<Loading />}><Routes><Route path="/sign/:token" element={<NdaSign />} /></Routes></Suspense>;
  }
  if (user === undefined) return <Starting />;
  if (!user) return loc.pathname.startsWith("/admin") ? <AdminLogin alone /> : <Login />;
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/new/:id" element={<Wizard />} />
        <Route path="/quote/:id" element={<Editor />} />
        <Route path="/quotes" element={<Quotes />} />
        <Route path="/invoices" element={<Invoices />} />
        <Route path="/invoice/:id" element={<InvoiceEditor />} />
        <Route path="/accounts" element={<Accounts />} />
        <Route path="/entry/:id" element={<EntryEditor />} />
        <Route path="/statement/:type/:name" element={<Statement />} />
        <Route path="/ndas" element={<Ndas />} />
        <Route path="/nda/:id" element={<NdaEditor />} />
        <Route path="/clients" element={<Clients />} />
        <Route path="/client/:id" element={<ClientFile />} />
        <Route path="/companies" element={<Companies />} />
        <Route path="/advisor" element={<Advisor />} />
        <Route path="/chat" element={<Chat />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/finance" element={isAdmin ? <Finance /> : <AdminLogin />} />
        <Route path="/admin" element={isAdmin ? <Admin /> : <AdminLogin />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Shell>
  );
}

export default function App() {
  useEffect(() => { document.documentElement.dataset.theme = THEME; }, []);
  return (
    <AuthProvider>
      {SHOW_BACKGROUND && (BACKGROUND === "neat" ? <NeatBackground /> : (
        <div className="photo-bg" aria-hidden="true"><i className="bg-blue" /><i className="bg-orange" /><i className="bg-green" /></div>
      ))}
      <HashRouter>
        <Gate />
      </HashRouter>
    </AuthProvider>
  );
}
