// Non-disclosure agreements (اتفاقية عدم إفصاح) between PLAN C and a client.
// Both parties are bound (mutual). The clauses start from DEFAULT_CLAUSES and
// can be added, edited, reordered or deleted per agreement. {{purpose}},
// {{years}} and {{city}} in a clause are filled from the agreement fields.
//
// Signing: PLAN C signs in the editor; the client signs either on the same
// device or through a private link (#/sign/<token>). The link reads a copy of
// the agreement in ndaShares/<token>, so the client never needs an account.

export const DEFAULT_CLAUSES = [
  {
    title: "تعريف المعلومات السرية",
    text: "يُقصد بالمعلومات السرية جميع المعلومات والبيانات التي يفصح عنها أحد الطرفين للطرف الآخر، بأي شكل كانت، شفهية أو مكتوبة أو إلكترونية أو مرئية، ومنها على سبيل المثال لا الحصر: الأفكار الإبداعية والحملات الإعلانية قبل إطلاقها، والنصوص والسيناريوهات والتصاميم والصور ومقاطع الفيديو الخام والنهائية، وخطط التسويق والأسعار والعروض، وبيانات العملاء والموردين، والأسرار التجارية والمعلومات المالية والفنية.",
  },
  {
    title: "الغرض من الإفصاح",
    text: "يتبادل الطرفان المعلومات السرية لغرض {{purpose}} فقط، ولا يجوز للطرف المتلقي استخدامها لأي غرض آخر دون موافقة كتابية مسبقة من الطرف المفصح.",
  },
  {
    title: "التزامات الطرفين",
    text: "يلتزم كل طرف بالمحافظة على سرية المعلومات التي يتلقاها، وبعدم الإفصاح عنها لأي طرف ثالث، وبعدم نسخها أو نشرها إلا بالقدر اللازم لتحقيق الغرض من هذه الاتفاقية. ولا يُطلع عليها إلا موظفيه ومستشاريه الذين تستلزم أعمالهم معرفتها، على أن يلتزموا بالسرية بما لا يقل عن أحكام هذه الاتفاقية، ويكون الطرف مسؤولا عن أي إخلال يقع منهم.",
  },
  {
    title: "الاستثناءات",
    text: "لا تُعد من المعلومات السرية المعلومات التي: كانت متاحة للعامة وقت الإفصاح عنها أو أصبحت كذلك دون إخلال من الطرف المتلقي، أو كانت معروفة لديه بشكل مشروع قبل الإفصاح، أو حصل عليها من طرف ثالث دون قيد على سريتها، أو طوّرها بشكل مستقل دون الاستعانة بالمعلومات السرية. كما يجوز الإفصاح عنها إذا طلبتها جهة حكومية أو قضائية مختصة، على أن يُخطر الطرف المفصح فورا متى كان ذلك ممكنا نظاما.",
  },
  {
    title: "الملكية الفكرية والأعمال الإبداعية",
    text: "تبقى المعلومات السرية ملكا للطرف المفصح، ولا يترتب على هذه الاتفاقية نقل أي حق ملكية أو ترخيص. وتبقى الأفكار والمفاهيم والتصاميم والمواد الإبداعية التي تقدمها PLAN C في مرحلة العرض ملكا لها، ولا يجوز للعميل استخدامها أو تنفيذها بنفسه أو عن طريق غيره إلا بموجب اتفاق مكتوب مع PLAN C.",
  },
  {
    title: "إعادة المعلومات وإتلافها",
    text: "يلتزم الطرف المتلقي عند انتهاء الغرض من الإفصاح، أو عند طلب الطرف المفصح كتابيا، بإعادة المعلومات السرية وجميع نسخها أو إتلافها بشكل نهائي، وتأكيد ذلك كتابيا خلال سبعة أيام عمل.",
  },
  {
    title: "مدة الاتفاقية",
    text: "تسري هذه الاتفاقية من تاريخ توقيعها، ويستمر التزام الطرفين بالسرية مدة {{years}} من تاريخ آخر إفصاح، حتى بعد انتهاء التعامل بينهما لأي سبب.",
  },
  {
    title: "الإخلال والتعويض",
    text: "يتحمل الطرف المخل بأي من أحكام هذه الاتفاقية تعويض الطرف الآخر عن جميع الأضرار والخسائر التي تلحق به نتيجة الإخلال، دون الإخلال بحق الطرف المتضرر في اتخاذ الإجراءات النظامية اللازمة لوقف الإخلال.",
  },
  {
    title: "عدم الالتزام بالتعاقد",
    text: "لا تُلزم هذه الاتفاقية أيا من الطرفين بإبرام أي عقد أو تعامل تجاري لاحق، ولا تُنشئ بينهما أي شراكة أو وكالة.",
  },
  {
    title: "النظام الواجب التطبيق وتسوية النزاعات",
    text: "تخضع هذه الاتفاقية لأنظمة المملكة العربية السعودية، ويسعى الطرفان إلى حل أي خلاف ينشأ عنها وديا، فإن تعذر ذلك خلال ثلاثين يوما يكون الاختصاص للمحاكم المختصة في مدينة {{city}}.",
  },
  {
    title: "أحكام عامة",
    text: "تمثل هذه الاتفاقية كامل الاتفاق بين الطرفين بشأن موضوعها، ولا يُعتد بأي تعديل عليها إلا إذا كان مكتوبا وموقعا من الطرفين. ويُعتد بالتوقيع الإلكتروني عليها وبنسختها الإلكترونية، ويحتفظ كل طرف بنسخة منها.",
  },
];

export const NDA_STATUSES = [
  { id: "draft", label: "مسودة", cls: "draft" },
  { id: "sent", label: "بانتظار توقيع العميل", cls: "sent" },
  { id: "signed", label: "موقعة من الطرفين", cls: "approved" },
];

const ORDINALS = ["الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر",
  "الحادي عشر", "الثاني عشر", "الثالث عشر", "الرابع عشر", "الخامس عشر", "السادس عشر", "السابع عشر", "الثامن عشر",
  "التاسع عشر", "العشرون"];
export const clauseLabel = (i) => `البند ${ORDINALS[i] || i + 1}`;

// "سنتين", "3 سنوات" ... as it reads inside a sentence
export function yearsText(n) {
  n = Math.max(1, Math.round(Number(n) || 0));
  if (n === 1) return "سنة واحدة";
  if (n === 2) return "سنتين";
  if (n <= 10) return `${n} سنوات`;
  return `${n} سنة`;
}

export const uid = () => Math.random().toString(36).slice(2, 10);

const blankSig = () => ({ name: "", title: "", date: "", img: "", w: 0, h: 0 });
const ksaToday = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);

// next number in the NDA-YYYY-0001 series
export function nextNdaNumber(ndas, year) {
  const pre = `NDA-${year}-`;
  const max = (ndas || []).reduce((m, x) => {
    const s = String(x.number || "");
    const n = s.startsWith(pre) ? parseInt(s.slice(pre.length), 10) : NaN;
    return Number.isFinite(n) && n > m ? n : m;
  }, 0);
  return pre + String(max + 1).padStart(4, "0");
}

// seller: Firestore settings/seller (Admin > بيانات الفواتير), copied in so a
// signed agreement never changes when the settings do
export function newNda(ndas, seller, user, from = {}) {
  const date = from.date || ksaToday();
  const s = seller || {};
  return {
    number: nextNdaNumber(ndas, date.slice(0, 4)),
    date,
    city: s.city || "الرياض",
    years: 2,
    purpose: "دراسة وتنفيذ مشروع تسويقي وإبداعي بين الطرفين",
    planc: {
      name: s.name || "PLAN C", cr: s.cr || "",
      address: [s.district, s.city].filter(Boolean).join("، "),
      rep: user?.name || "", title: "",
    },
    client: { name: "", cr: "", rep: "", title: "", address: "", email: "", phone: "" },
    clauses: DEFAULT_CLAUSES.map((c) => ({ id: uid(), ...c })),
    sign: { planc: blankSig(), client: blankSig() },
    shareId: "",
    ...from,
  };
}

export const fillClause = (text, nda) => String(text || "")
  .replaceAll("{{purpose}}", nda.purpose || "التعاون بين الطرفين")
  .replaceAll("{{years}}", yearsText(nda.years))
  .replaceAll("{{city}}", nda.city || "الرياض");

export function preamble(nda) {
  return `حُررت هذه الاتفاقية بتاريخ ${nda.date || "—"} بين الطرفين المذكورين أعلاه، ويُشار إلى كل منهما بـ"الطرف" وإليهما معا بـ"الطرفين". ولما كان الطرفان يرغبان في تبادل معلومات سرية لغرض ${nda.purpose || "التعاون بين الطرفين"}، فقد اتفقا وهما بكامل الأهلية المعتبرة شرعا ونظاما على ما يلي:`;
}

export const signed = (sig) => !!sig?.img;

export function statusOf(nda) {
  if (signed(nda.sign?.planc) && signed(nda.sign?.client)) return "signed";
  if (nda.shareId) return "sent";
  return "draft";
}
export const statusInfo = (s) => NDA_STATUSES.find((x) => x.id === s) || NDA_STATUSES[0];

export function missingNda(nda) {
  const out = [];
  if (!nda.client?.name) out.push("اسم الطرف الثاني");
  if (!nda.client?.rep) out.push("اسم ممثل الطرف الثاني");
  if (!nda.planc?.rep) out.push("اسم ممثل PLAN C");
  if (!(nda.clauses || []).some((c) => c.text?.trim())) out.push("بند واحد على الأقل");
  return out;
}

// what the signing link shows: the agreement without the client's signature
export function shareCopy(nda) {
  const { id: _i, createdAt: _c, updatedAt: _u, createdBy: _cb, updatedBy: _ub, shareId: _s, ...doc } = nda; // eslint-disable-line no-unused-vars
  return { ...doc, sign: { ...doc.sign, client: blankSig() } };
}

// a hard-to-guess id for the signing link
export function newToken() {
  const a = new Uint8Array(18);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
}

export const signLink = (token) => `${location.origin}${location.pathname}#/sign/${token}`;
