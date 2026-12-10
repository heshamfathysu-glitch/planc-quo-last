// «المحاسب الغبي»: plain word rules for what the user types in the chat.
// No AI: Arabic letters are normalized, then words are matched against the
// option labels, the saved clients and services, and the learned words.

const DIGITS = "٠١٢٣٤٥٦٧٨٩";
const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

// Arabic-Indic digits to 0-9, Arabic comma and decimal mark to . and ,
export function westernDigits(s) {
  return String(s ?? "")
    .replace(/[٠-٩]/g, (d) => String(DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/٫/g, ".")
    .replace(/٬/g, ",");
}

// one spelling for matching: no diacritics or tatweel, one alef, ه for ة,
// ي for ى, lower-case Latin
export function norm(s) {
  return westernDigits(s)
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[^\p{L}\p{N}\s.%-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// the definite article and a leading و / ب / ل / ف do not change a word
const STRIP = /^(وال|بال|لل|فال|كال|ال|و|ب|ل|ف)(?=\p{L}{3,})/u;
export const stem = (w) => norm(w).replace(STRIP, "");
export const words = (s) => norm(s).split(" ").filter(Boolean).map(stem).filter((w) => w.length > 1 || /\d/.test(w));

// a number in the text: "1,500" "١٥٠٠" "2.5 الف" "3 آلاف"
export function parseNumber(s) {
  const t = westernDigits(s).replace(/(\d),(?=\d{3}\b)/g, "$1");
  const m = t.match(/-?\d+(?:\.\d+)?/);
  if (!m) {
    if (/\bالف\b|\bألف\b/.test(t)) return 1000;
    return null;
  }
  let n = Number(m[0]);
  if (/(الف|ألف|آلاف|الاف|k\b)/i.test(t.slice(m.index + m[0].length, m.index + m[0].length + 8))) n *= 1000;
  return Number.isFinite(n) ? n : null;
}

const pad = (n) => String(n).padStart(2, "0");
// Saudi date (UTC+3) as YYYY-MM-DD, plus n days
export function ksaDate(plusDays = 0, now = Date.now()) {
  return new Date(now + 3 * 3600e3 + plusDays * 864e5).toISOString().slice(0, 10);
}
export function addDaysISO(iso, n) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + Number(n || 0));
  return d.toISOString().slice(0, 10);
}

// a date in the text: اليوم / امس / بكرة / بعد 7 ايام / 2026-12-09 / 9/12/2026 / 9-12
export function parseDate(s, now = Date.now()) {
  const t = norm(s);
  if (!t) return null;
  if (/^(اليوم|الحين|الان|today)$/.test(t)) return ksaDate(0, now);
  if (/^(امس|البارحه|yesterday)$/.test(t)) return ksaDate(-1, now);
  if (/^(بكره|بكرا|غدا|tomorrow)$/.test(t)) return ksaDate(1, now);
  const after = t.match(/بعد (\d+) (يوم|ايام|اسبوع|اسابيع|شهر)/);
  if (after) {
    const n = Number(after[1]) * (after[2].startsWith("اسبوع") || after[2] === "اسابيع" ? 7 : after[2] === "شهر" ? 30 : 1);
    return ksaDate(n, now);
  }
  let m = t.match(/(\d{4})[-/. ](\d{1,2})[-/. ](\d{1,2})/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = t.match(/(\d{1,2})[-/. ](\d{1,2})(?:[-/. ](\d{2,4}))?/);
  if (m) {
    let y = m[3] ? +m[3] : +ksaDate(0, now).slice(0, 4);
    if (y < 100) y += 2000;
    return valid(y, +m[2], +m[1]);
  }
  return null;
}
function valid(y, mo, d) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const iso = `${y}-${pad(mo)}-${pad(d)}`;
  return new Date(iso + "T00:00:00Z").toISOString().slice(0, 10) === iso ? iso : null;
}

// how well a typed text names a label: 0 none, 1 shares a word, 2 contains
// it, 3 the same
export function score(text, label) {
  const a = norm(text), b = norm(label);
  if (!a || !b) return 0;
  if (a === b) return 3;
  if (a.includes(b) || (b.includes(a) && a.length >= 3)) return 2;
  const wa = new Set(words(a)), wb = words(b);
  return wb.some((w) => w.length >= 3 && wa.has(w)) ? 1 : 0;
}

// the best option for a typed text, or null when two are equally good
export function bestMatch(text, options, labelOf = (o) => o.label) {
  let best = null, top = 0, tie = false;
  for (const o of options || []) {
    const sc = Math.max(...[labelOf(o), ...(o.aliases || [])].map((l) => score(text, l)));
    if (sc > top) { best = o; top = sc; tie = false; } else if (sc && sc === top) tie = true;
  }
  return top && !tie ? best : null;
}

// every option the text names (for several services in one message): the
// whole label, or a word of it that no other option has ("ريلز")
export function allMatches(text, options, labelOf = (o) => o.label) {
  const list = options || [];
  const tw = new Set(words(text));
  const count = {};
  for (const o of list) for (const w of new Set(words(labelOf(o)))) count[w] = (count[w] || 0) + 1;
  return list.filter((o) => {
    if ([labelOf(o), ...(o.aliases || [])].some((l) => score(text, l) >= 2)) return true;
    return words(labelOf(o)).some((w) => w.length >= 3 && count[w] === 1 && tw.has(w));
  });
}

export const YES = ["نعم", "ايوه", "ايه", "اي", "اكيد", "تمام", "صح", "اوكي", "ok", "yes", "موافق", "يب"];
export const NO = ["لا", "لأ", "مو", "ما", "no", "كلا", "خطا"];
export function yesNo(text) {
  const t = norm(text);
  if (YES.some((w) => t === norm(w) || t.startsWith(norm(w) + " "))) return true;
  if (NO.some((w) => t === norm(w) || t.startsWith(norm(w) + " "))) return false;
  return null;
}

// what the first message asks for: { intent: invoice | quote | null }
export function intentOf(text) {
  const t = norm(text);
  if (/فاتور|فواتير|invoice/.test(t)) return "invoice";
  if (/عرض|عروض|quote|تسعير/.test(t)) return "quote";
  return null;
}

// quantities written before a service: "3 ريلز و 20 صوره" → [{n:3, at}, ...]
export function quantitiesNear(text, label) {
  const t = norm(text);
  const w = words(label).filter((x) => x.length >= 3);
  for (const word of w) {
    const at = t.indexOf(word);
    if (at < 0) continue;
    const before = t.slice(Math.max(0, at - 12), at).match(/(\d+)\s*\S*\s*$/);
    if (before) return Number(before[1]);
    const after = t.slice(at + word.length, at + word.length + 10).match(/^\s*(\d+)/);
    if (after) return Number(after[1]);
  }
  return null;
}
