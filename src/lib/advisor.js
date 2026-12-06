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
