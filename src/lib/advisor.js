// "المستشار المالي": three roles that answer in Claude on the user's own
// subscription. The app writes the message (the role's instructions, a
// summary of the app's data the person chose, and the question) and opens
// Claude with it; no API key and no server.
import { invoiceTotals, paymentSummary, typeOf, invoiceStatusLabel, money2 } from "./invoice.js";
import { statusLabel, CLIENT_TYPES } from "../data/catalog.js";

export const ROLES = [
  {
    id: "accountant",
    label: "المحاسب القانوني",
    en: "ACCOUNTANT",
    intro: "الضريبة والزكاة، القيود المحاسبية، الفوترة الإلكترونية، الربحية والتدفق النقدي.",
    brief: "أنت محاسب قانوني سعودي خبير. تختص بضريبة القيمة المضافة (15٪) وإقراراتها، والفوترة الإلكترونية (فاتورة) بمرحلتيها، والزكاة، والقيود المحاسبية وفق المعايير المعتمدة في المملكة، والتسعير والربحية والتدفق النقدي والتحصيل.",
    data: ["invoices"],
    examples: [
      "كم ضريبة القيمة المضافة المستحقة علي هذا الربع حسب فواتيري؟",
      "ما القيود المحاسبية لفاتورة تُدفع على دفعتين؟",
      "هل يلزمني الربط مع المرحلة الثانية من الفوترة الإلكترونية؟",
    ],
  },
  {
    id: "lawyer",
    label: "المحامي",
    en: "LAWYER",
    intro: "العقود واتفاقيات عدم الإفصاح، الملكية الفكرية للمحتوى، نظام العمل، المطالبات والتحصيل.",
    brief: "أنت محام سعودي خبير في الأنظمة التجارية. تختص بصياغة ومراجعة العقود مع العملاء والمصورين المستقلين، واتفاقيات عدم الإفصاح، وحقوق الملكية الفكرية للمحتوى والصور والفيديو، ونظام العمل، ونظام المعاملات المدنية، ونظام حماية البيانات الشخصية، وإجراءات المطالبة بالمستحقات (ومنها منصة ناجز والتنفيذ).",
    data: [],
    examples: [
      "اكتب لي بند ملكية فكرية لعقد تصوير وإنتاج فيديو.",
      "عميل تأخر في السداد، ما الخطوات النظامية للمطالبة؟",
      "راجع العقد الذي سأرفقه واذكر البنود الخطرة علي.",
    ],
  },
  {
    id: "auditor",
    label: "المدقق",
    en: "AUDITOR",
    intro: "يراجع الفواتير والعملاء والعروض، ويكتشف النواقص والأخطاء والمبالغ غير المحصلة.",
    brief: "أنت مدقق حسابات سعودي دقيق. راجع البيانات المرفقة بندا بندا: البيانات الإلزامية في الفاتورة الضريبية وفق متطلبات هيئة الزكاة والضريبة والجمارك (الرقم الضريبي، العنوان، السجل)، وتسلسل أرقام الفواتير، وصحة الضريبة، والمبالغ غير المحصلة والمتأخرة، وتطابق العروض المعتمدة مع الفواتير. اذكر كل ملاحظة مع رقم الفاتورة أو اسم العميل، ورتبها من الأخطر.",
    data: ["invoices", "clients", "quotes"],
    examples: [
      "دقق فواتيري واذكر كل فاتورة تنقصها بيانات إلزامية.",
      "ما المبالغ المتأخرة ومن العملاء المتأخرون في السداد؟",
      "هل كل عرض سعر معتمد له فاتورة؟",
    ],
  },
];
export const roleOf = (id) => ROLES.find((r) => r.id === id) || ROLES[0];

export const DATA_SOURCES = [
  { id: "invoices", label: "الفواتير" },
  { id: "clients", label: "العملاء" },
  { id: "quotes", label: "عروض الأسعار" },
];

const LIMIT = 80;
const newest = (list, key) => [...(list || [])].sort((a, b) => String(b[key] || b.updatedAt || "").localeCompare(String(a[key] || a.updatedAt || "")));
const cell = (v) => String(v ?? "").replace(/[|\n]+/g, " ").trim() || "—";
const row = (vals) => vals.map(cell).join(" | ");

function invoicesBlock(invoices) {
  const list = newest(invoices, "issueDate");
  let total = 0, paid = 0, remaining = 0, vat = 0;
  const rows = list.map((inv) => {
    const t = invoiceTotals(inv);
    const p = paymentSummary(inv, t);
    if (inv.status !== "draft") { total += t.total; paid += p.paid; remaining += p.remaining; vat += t.vat; }
    return row([inv.number, typeOf(inv.type).short, invoiceStatusLabel(inv.status), inv.issueDate, inv.dueDate, inv.buyer?.name, inv.buyer?.vat, inv.buyer?.cr, [inv.buyer?.building, inv.buyer?.street, inv.buyer?.district, inv.buyer?.city, inv.buyer?.postal].filter(Boolean).join(" "), money2(t.taxable), money2(t.vat), money2(t.total), money2(p.paid), money2(p.remaining), inv.archived ? "مؤرشفة" : ""]);
  });
  return [
    `## الفواتير (${list.length}${list.length > LIMIT ? `، أحدث ${LIMIT} فقط` : ""}) بالريال السعودي`,
    `إجمالي الفواتير غير المسودة: ${money2(total)}، منها ضريبة ${money2(vat)}، المحصل ${money2(paid)}، المتبقي ${money2(remaining)}.`,
    "رقم | النوع | الحالة | تاريخ الإصدار | تاريخ الاستحقاق | المشتري | الرقم الضريبي | السجل | العنوان | قبل الضريبة | الضريبة | الإجمالي | المدفوع | المتبقي | ملاحظة",
    ...rows.slice(0, LIMIT),
  ].join("\n");
}

function clientsBlock(clients) {
  const list = [...(clients || [])].sort((a, b) => (a.name || "").localeCompare(b.name || "", "ar"));
  const type = (id) => CLIENT_TYPES.find((t) => t.id === id)?.label || "";
  return [
    `## العملاء (${list.length}${list.length > LIMIT * 1.5 ? `، أول ${LIMIT * 1.5} فقط` : ""})`,
    "الاسم | التصنيف | الرقم الضريبي | السجل | المدينة | العنوان",
    ...list.slice(0, LIMIT * 1.5).map((c) => row([c.name, type(c.type), c.vat, c.cr, c.city, [c.building, c.street, c.district, c.postal].filter(Boolean).join(" ")])),
  ].join("\n");
}

function quotesBlock(quotes) {
  const list = newest(quotes, "createdAt").filter((q) => q.data?.client || q.total);
  return [
    `## عروض الأسعار (${list.length}${list.length > LIMIT ? `، أحدث ${LIMIT} فقط` : ""})`,
    "رقم العرض | التاريخ | العميل | الموضوع | الإجمالي | الحالة",
    ...list.slice(0, LIMIT).map((q) => row([q.data?.quote_no, q.data?.issue_date, q.data?.client, q.data?.subtitle, q.total ? money2(q.total) : "", statusLabel(q.status)])),
  ].join("\n");
}

export function dataSummary(data, picks) {
  const parts = [];
  if (picks.includes("invoices") && data.invoices?.length) parts.push(invoicesBlock(data.invoices));
  if (picks.includes("clients") && data.clients?.length) parts.push(clientsBlock(data.clients));
  if (picks.includes("quotes") && data.quotes?.length) parts.push(quotesBlock(data.quotes));
  return parts.join("\n\n");
}

export function buildPrompt({ role, question, data, picks, seller }) {
  const r = roleOf(role);
  const who = [seller?.name, seller?.city].filter(Boolean).join("، ");
  const summary = dataSummary(data || {}, picks || []);
  return [
    `${r.brief}`,
    `تعمل لصالح منشأة PLAN C${who ? ` (${who})` : ""}، وهي منشأة إنتاج محتوى وتصوير وتسويق في المملكة العربية السعودية.`,
    "",
    "طريقة الإجابة:",
    "- أجب بالعربية بوضوح واختصار، وبنقاط مرقمة عند الحاجة، وابدأ بالخلاصة.",
    "- اعتمد على الأنظمة السعودية السارية واذكر اسم النظام أو الجهة. إن لم تكن متأكدا من حكم أو نسبة أو موعد حديث فقل ذلك وتحقق منه إن أمكنك البحث.",
    "- استخدم البيانات المرفقة عند الحاجة فقط، ولا تخترع أرقاما ليست فيها.",
    "- إن كان الأمر يحتاج مختصا مرخصا (توقيع قوائم مالية، إقرار رسمي، ترافع) فاذكر ذلك.",
    summary ? `\n# بيانات من تطبيق PLAN C\n${summary}` : null,
    "",
    "# السؤال",
    question.trim(),
  ].filter((x) => x !== null).join("\n");
}

// ---------------------------------------------------------------- محاكاة قضية
// A mock hearing on a dispute with a client: the client's lawyer, PLAN C's
// lawyer and a Saudi commercial-court judge, with the client's file from the
// app (quotes with their terms, invoices with payments, NDAs) attached.
export const COURT = {
  id: "court",
  label: "محاكاة قضية",
  en: "MOCK HEARING",
  intro: "جلسة تجريبية لنزاع مع عميل: محامي العميل، محامي PLAN C، وقاض سعودي في المحكمة التجارية، مع ملف العميل من التطبيق.",
};

export const COURT_MODES = [
  { id: "full", label: "جلسة كاملة (الأدوار الثلاثة)" },
  { id: "client", label: "محامي العميل فقط (أقوى دفوعه ضدي)" },
  { id: "ours", label: "محامي PLAN C فقط (دفاعي ومطالبتي)" },
  { id: "judge", label: "القاضي فقط (الحكم المرجح)" },
];

const same = (a, b) => String(a || "").trim() && String(a || "").trim() === String(b || "").trim();

// the parts of a quote that matter in a dispute: scope, prices, terms
function quoteText(q) {
  const d = q.data || {};
  const out = [`### عرض السعر ${d.quote_no || ""} بتاريخ ${d.issue_date || "—"} (الحالة: ${statusLabel(q.status)}${q.total ? `، الإجمالي ${money2(q.total)} ر.س` : ""})`];
  if (d.subtitle) out.push(`الموضوع: ${d.subtitle}`);
  if (d.valid_until) out.push(`صالح حتى: ${d.valid_until}`);
  for (const p of d.pages || []) {
    for (const b of p.blocks || []) {
      if (b.type === "card") for (const it of b.items || []) out.push(`- بند: ${it.title || ""}${it.amount ? ` = ${money2(it.amount)} ر.س` : ""}`);
      if (b.type === "box") { out.push(`${b.title || "يشمل"}:`); for (const l of b.lines || []) if (l) out.push(`  • ${l}`); }
      if (b.type === "terms") for (const t of b.items || []) if (t.title || t.text) out.push(`- شرط: ${t.title ? `${t.title}: ` : ""}${t.text || ""}`);
      if ((b.type === "intro" || b.type === "note") && b.text) out.push(b.text);
    }
  }
  return out.join("\n");
}

function invoiceText(inv) {
  const t = invoiceTotals(inv);
  const p = paymentSummary(inv, t);
  const out = [`### الفاتورة ${inv.number || ""} (${typeOf(inv.type).label}، ${invoiceStatusLabel(inv.status)}) بتاريخ ${inv.issueDate || "—"}، الاستحقاق ${inv.dueDate || "—"}`];
  for (const it of inv.items || []) out.push(`- ${it.title || ""}${it.desc ? ` (${it.desc})` : ""}: ${it.qty} × ${money2(it.price)}`);
  out.push(`الإجمالي ${money2(t.total)} ر.س، المدفوع ${money2(p.paid)}، المتبقي ${money2(p.remaining)}.`);
  for (const x of inv.installments || []) out.push(`- دفعة ${x.label || ""}: ${money2(x.amount)} ${x.due ? `تستحق ${x.due}` : ""} ${x.paid ? `مدفوعة ${x.paidDate || ""}` : "غير مدفوعة"}`);
  if (inv.notes) out.push(`ملاحظات: ${inv.notes}`);
  return out.join("\n");
}

function ndaText(n) {
  return [`### اتفاقية عدم إفصاح ${n.number || ""} بتاريخ ${n.date || "—"}، مدتها ${n.years || "—"} سنة، الغرض: ${n.purpose || "—"}`,
    `موقعة من PLAN C: ${n.sign?.planc?.img ? "نعم" : "لا"}، من العميل: ${n.sign?.client?.img ? "نعم" : "لا"}`].join("\n");
}

// everything in the app about one client
export function caseFile(name, { clients, quotes, invoices, ndas }) {
  if (!name) return "";
  const c = (clients || []).find((x) => same(x.name, name)) || {};
  const qs = (quotes || []).filter((q) => same(q.data?.client, name));
  const is = (invoices || []).filter((i) => same(i.buyer?.name, name));
  const ns = (ndas || []).filter((n) => same(n.client?.name, name));
  const out = [`## ملف العميل: ${name}`];
  const info = [["السجل التجاري", c.cr], ["الرقم الضريبي", c.vat], ["المدينة", c.city], ["الشخص المسؤول", c.contact], ["ملاحظات", c.notes]].filter(([, v]) => v);
  for (const [k, v] of info) out.push(`${k}: ${v}`);
  if (!qs.length && !is.length && !ns.length) out.push("لا توجد عروض أو فواتير أو اتفاقيات مسجلة لهذا العميل في التطبيق.");
  out.push(...qs.map(quoteText), ...is.map(invoiceText), ...ns.map(ndaText));
  return out.join("\n\n");
}

// clients the dispute can be about: the registry plus names on quotes and invoices
export function caseClients({ clients, quotes, invoices }) {
  const names = new Set();
  for (const c of clients || []) if (c.name) names.add(c.name.trim());
  for (const q of quotes || []) if (q.data?.client) names.add(q.data.client.trim());
  for (const i of invoices || []) if (i.buyer?.name) names.add(i.buyer.name.trim());
  return [...names].sort((a, b) => a.localeCompare(b, "ar"));
}

const MODE_TASK = {
  full: `أدر جلسة تجريبية كاملة بثلاثة أدوار، وافصل بينها بعناوين واضحة:
1. **محامي العميل:** أقوى الدفوع والطلبات التي سيقدمها العميل ضد PLAN C، بما فيها الدفوع الشكلية (الاختصاص، التقادم، صفة التمثيل) والموضوعية، مستندا إلى البيانات المرفقة.
2. **محامي PLAN C:** الرد على كل دفع بندا بندا، والطلبات الختامية، والأسانيد النظامية (نظام المعاملات المدنية، نظام المحاكم التجارية ولائحته، نظام الإثبات، نظام الفوترة الإلكترونية عند الحاجة).
3. **القاضي (الدائرة التجارية):** أسئلته للطرفين، ثم التسبيب، ثم منطوق الحكم المرجح مع درجة ثقة تقريبية ولماذا.`,
  client: "تقمص دور **محامي العميل** فقط: اكتب أقوى لائحة دفاع ودفوع ضد PLAN C (الشكلية والموضوعية) والطلبات المتوقعة، مستندا إلى البيانات المرفقة، ثم بيّن لـ PLAN C كيف يرد على كل منها.",
  ours: "تقمص دور **محامي PLAN C** فقط: اكتب صحيفة دعوى مختصرة أو مذكرة دفاع حسب موقف PLAN C، بالوقائع والأسانيد النظامية والطلبات الختامية، وتوقع دفوع العميل وردك عليها.",
  judge: "تقمص دور **قاض سعودي في الدائرة التجارية** فقط: حدد محل النزاع، والأسئلة التي ستوجهها لكل طرف، وعبء الإثبات على من، ثم التسبيب ومنطوق الحكم المرجح مع درجة ثقة تقريبية.",
};

export function buildCourtPrompt({ client, dispute, claim, mode = "full", data, seller }) {
  const who = [seller?.name && seller.name !== "PLAN C" ? seller.name : "", seller?.cr ? `سجل تجاري ${seller.cr}` : "", seller?.city].filter(Boolean).join("، ");
  const file = caseFile(client, data || {});
  return [
    "أنت خبير في التقاضي التجاري في المملكة العربية السعودية. المطلوب محاكاة تدريبية لنزاع بين منشأة PLAN C (منشأة إنتاج محتوى وتصوير وتسويق) وأحد عملائها، لتقييم موقفها قبل أي إجراء.",
    who ? `بيانات PLAN C: ${who}.` : null,
    client ? `العميل: ${client}.` : null,
    "",
    MODE_TASK[mode] || MODE_TASK.full,
    "",
    "في الختام، وفي كل الأحوال، أضف:",
    "- **نقاط ضعف PLAN C** مرتبة من الأخطر.",
    "- **الأدلة التي يجب جمعها الآن** (محادثات واتساب، إيميلات، محاضر تسليم، روابط الملفات، الفواتير الإلكترونية...).",
    "- **الطريق الأنسب:** تسوية ودية، إنذار، مطالبة عبر ناجز، أو دعوى، مع التقدير التقريبي للمدة والتكلفة، واقتراح نص تسوية إن كان مناسبا.",
    "",
    "قواعد: أجب بالعربية. اعتمد على الأنظمة السعودية السارية واذكرها بأسمائها، ولا تخترع أرقام مواد أو سوابق قضائية، وإن لم تكن متأكدا فقل ذلك. استخدم الوقائع المذكورة والبيانات المرفقة فقط، واذكر ما ينقص من معلومات. هذه محاكاة لا تغني عن محام مرخص.",
    "",
    "# وقائع النزاع كما يرويها PLAN C",
    dispute.trim(),
    claim?.trim() ? `\n# ما يطلبه PLAN C\n${claim.trim()}` : null,
    file ? `\n# بيانات من تطبيق PLAN C\n${file}` : null,
  ].filter((x) => x !== null).join("\n");
}
