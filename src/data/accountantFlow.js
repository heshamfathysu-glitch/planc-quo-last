// «المحاسب الغبي»: the whole conversation, step by step. To add a question
// or a branch, add a step here and point an option's `next` at it. The
// message texts (`say`) can also be changed without code in Admin >
// المحاسب الغبي (settings/accountantFlow). See src/lib/accountant.js for the
// shape of a step.
import { CLIENT_TYPES } from "./catalog.js";
import { PAY_METHODS, INVOICE_STATUSES, invoiceTotals, paymentSummary, invoiceStatusLabel } from "../lib/invoice.js";
import { todayISO } from "../lib/compose.js";
import { INVOICE_FULL_PROMPT, parseFullReply, convertItems } from "../lib/invoiceImport.js";
import { norm, parseNumber, parseDate, yesNo, intentOf, allMatches, bestMatch, quantitiesNear, ksaDate, addDaysISO } from "../lib/chatText.js";
import {
  clientMemory, learnedKeys, rememberWord, rememberService, rememberClient, rememberDefaults,
  forgetWord, forgetService, forgetClient, forgetClientPrice, clearMemory,
} from "../lib/accountantMemory.js";
import {
  serviceCatalog, serviceOf, listPrice, earlierPrices, lastClientPrice, suggestType, previewTotals,
  buildInvoice, ctxFromInvoice, invoiceRows, ensureInstallment, newQuoteRecord, ctxFromQuote,
  applyQuoteEdits, quoteRows, money, toNet, invoiceFromQuote, quoteFromPackageData, copyQuoteFor,
} from "../lib/accountantOps.js";

const TYPE_LABEL = { standard: "فاتورة ضريبية", simplified: "فاتورة ضريبية مبسطة", plain: "فاتورة بدون ضريبة" };
const isInv = (c) => c.doc === "invoice";
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// ------------------------------------------------------------ helpers
// a list to pick from: the newest first, ten at a time; typing filters it
function pickList(items, { label, q, limit = 10 }) {
  const f = q ? items.filter((x) => norm(label(x)).includes(norm(q)) || norm(q).split(" ").every((w) => norm(label(x)).includes(w))) : items;
  return f.slice(0, limit);
}
const byNewest = (a, b) => String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || ""));
const clientLabel = (c) => c.name || "—";
const invLabel = (i) => `${i.number} · ${i.buyer?.name || "بدون اسم"} · ${money(invoiceTotals(i).total)} · ${invoiceStatusLabel(i.status)}`;
const quoteLabel = (q) => `${q.data?.quote_no || "عرض"} · ${q.data?.client || q.client || ""} · ${money(q.total || 0)}`;
const quotesWithData = (env) => (env.quotes || []).filter((q) => q.data?.pages).sort(byNewest);

// typing in a list step: one match picks it, several filter the list
function filterText(items, label, text, pick) {
  const hits = items.filter((x) => norm(label(x)).includes(norm(text)));
  if (hits.length === 1) return pick(hits[0]);
  if (!hits.length) return { again: true, say: `ما لقيت «${text}» 🔎 جرب كلمة ثانية.`, ctx: { q: "" } };
  return { again: true, say: `لقيت ${hits.length} نتائج، اختر منها 👇`, ctx: { q: text } };
}

// where a section goes when it ends: back to the summary when the user is
// fixing one part, otherwise the next section
const cont = (c, normal) => c.back || normal;
const afterClient = (c) => cont(c, isInv(c) ? "inv.type" : c.svcs?.length ? "svc.more" : "svc.pick");
const nextUnpriced = (c) => (c.svcs || []).findIndex((s) => s.price == null);
const afterPrices = (c) => (c.manage ? "svc.manage" : cont(c, "disc"));
const afterDisc = (c) => cont(c, isInv(c) ? "pay.full" : "q.valid");
const afterPay = (c) => cont(c, "d.issue");
const cur = (c) => c.svcs?.[c.i] || {};

function priceDone(c, price) {
  const svcs = c.svcs.map((s, j) => (j === c.i ? { ...s, price: r2(price) } : s));
  const ctx = { svcs, single: false };
  const i = (c.single ? -1 : svcs.findIndex((s) => s.price == null));
  return i >= 0 ? { ctx: { ...ctx, i }, next: "svc.qty" } : { ctx, next: afterPrices({ ...c, ...ctx }) };
}

// services named in a text (option labels, learned words), with quantities
function servicesInText(env, text) {
  const cat = serviceCatalog(env);
  const found = allMatches(text, cat);
  for (const { key } of learnedKeys(env.mem, text)) {
    const s = cat.find((x) => x.key === key);
    if (s && !found.includes(s)) found.push(s);
  }
  return found.map((s) => {
    const qty = s.fixed ? 1 : quantitiesNear(text, s.label);
    return { key: s.key, label: s.label, includes: s.includes, fixed: s.fixed, qty: qty || (s.fixed ? 1 : null), price: null };
  });
}
const addSvcs = (c, add) => {
  const have = c.svcs || [];
  return [...have, ...add.filter((a) => !have.some((h) => h.key === a.key))];
};
const svcList = (c) => (c.svcs || []).map((s) => `${s.label}${s.qty ? ` × ${s.qty}` : ""}`).join("، ") || "—";

// a client from an invoice buyer or a client record
const asClient = (c) => ({ name: c.name || "", vat: c.vat || "", cr: c.cr || "", building: c.building || "", street: c.street || "", district: c.district || "", city: c.city || "", postal: c.postal || "", ...(c.type ? { type: c.type } : {}) });

// national address typed in one line: "1234، شارع الملك فهد، العليا، الرياض، 12345"
function parseAddress(text) {
  const parts = String(text).split(/[،,\n]+/).map((x) => x.trim()).filter(Boolean);
  const o = {};
  const rest = [];
  for (const p of parts) {
    if (/^\d{4}$/.test(p) && !o.building) o.building = p;
    else if (/^\d{5}$/.test(p)) o.postal = p;
    else rest.push(p);
  }
  const street = rest.find((p) => /شارع|طريق/.test(p));
  if (street) { o.street = street; rest.splice(rest.indexOf(street), 1); }
  const district = rest.find((p) => /^حي/.test(p));
  if (district) { o.district = district; rest.splice(rest.indexOf(district), 1); }
  if (rest.length) o.city = rest.pop();
  if (rest.length && !o.district) o.district = rest.pop();
  if (rest.length && !o.street) o.street = rest.join("، ");
  return o;
}

async function loadInvoice(env, id) {
  return (env.invoices || []).find((i) => i.id === id) || env.db.get("invoices", id);
}

// after an invoice or quote is saved: remember the client's answers
async function learnFrom(env, c) {
  if (!c.client?.name) return;
  const prices = {};
  for (const s of c.svcs || []) if (s.price != null && !s.key.startsWith("x:")) prices[s.key] = r2(s.price);
  await rememberClient(env.db, env.mem, c.client.name, {
    ...(isInv(c) ? { invType: c.invType, payMethod: c.payMethod } : {}),
    lastServices: (c.svcs || []).filter((s) => !s.key.startsWith("x:")).map((s) => ({ key: s.key, label: s.label, qty: s.qty, fixed: s.fixed })),
    prices,
  }, env.user);
  if (isInv(c) && c.issueDate && c.dueDate && !c.pay?.full) {
    const days = Math.round((new Date(c.dueDate) - new Date(c.issueDate)) / 864e5);
    if (days > 0 && days <= 120) await rememberClient(env.db, env.mem, c.client.name, { dueDays: days }, env.user);
  }
}

const dateOpts = (base) => [
  { label: "📅 اليوم", value: "today", go: () => ({ ctx: { [base]: ksaDate(0) } }) },
  { label: "أمس", value: "yesterday", go: () => ({ ctx: { [base]: ksaDate(-1) } }) },
  { label: "✍️ تاريخ آخر", value: "other", go: () => ({ again: true, say: "اكتب التاريخ مثل 2026-12-09 أو 9/12 📅" }) },
];
const dateText = (field, next) => (c, text) => {
  const d = parseDate(text);
  if (!d) return { again: true, say: "ما فهمت التاريخ 📅 اكتب مثلا 2026-12-09 أو 9/12 أو «اليوم»." };
  return { ctx: { [field]: d }, next: typeof next === "function" ? next(c) : next };
};

// ------------------------------------------------------------ the flow
export const accountantFlow = {
  start: "root",
  steps: {
    // ======== start
    root: {
      say: "المحاسب الغبي هنا 😎 اطلب وتمنى!\nهل تريد فاتورة؟ عرض سعر؟",
      placeholder: "اكتب طلبك… مثل: فاتورة لهوتلاين 3 ريلز",
      options: [
        { label: "🧾 فاتورة", value: "invoice", next: "inv.menu", go: () => ({ ctx: { doc: "invoice" } }) },
        { label: "💼 عرض سعر", value: "quote", next: "q.menu", go: () => ({ ctx: { doc: "quote" } }) },
        { label: "📎 أرفق ملف", value: "file", next: "file.ask", go: () => ({ ctx: { doc: "invoice", mode: "learn" } }) },
        { label: "🧠 ما تعلمته", value: "memory", next: "mem.show" },
      ],
      // "فاتورة لهوتلاين 3 ريلز": the request in one line
      onText: (c, text, env) => {
        const doc = intentOf(text);
        if (!doc) return null;
        const client = bestMatch(text, env.clients || [], (x) => x.name);
        const svcs = servicesInText(env, text);
        const ctx = { doc, mode: "new", svcs, ...(client ? { client: asClient(client), clientId: client.id } : {}) };
        const bits = [doc === "invoice" ? "فاتورة" : "عرض سعر", client ? `لـ ${client.name}` : "", svcs.length ? `فيها ${svcList(ctx)}` : ""].filter(Boolean).join(" ");
        return { ctx, say: `فهمت: ${bits} 👌`, next: client ? afterClient(ctx) : "c.kind" };
      },
    },

    // ======== clients
    "c.kind": {
      say: "اسم الشركة أو العميل؟ 👤\nعميل سابق أم عميل جديد؟",
      placeholder: "أو اكتب اسم العميل",
      options: [
        { label: "👤 عميل سابق", value: "old", next: "c.pick", go: () => ({ ctx: { q: "" } }) },
        { label: "➕ عميل جديد", value: "new", next: "c.name" },
      ],
      onText: (c, text, env) => {
        const hit = bestMatch(text, env.clients || [], (x) => x.name);
        if (hit) return { ctx: { client: asClient(hit), clientId: hit.id, newClient: false }, say: `👍 ${hit.name}`, next: afterClient(c) };
        if (norm(text).length < 2) return null;
        return { ctx: { client: { name: text.trim() }, newClient: true, clientId: null }, say: `عميل جديد: ${text.trim()} ✍️`, next: isInv(c) ? "c.vat" : "q.ctype" };
      },
    },
    "c.pick": {
      say: "اختر العميل من القائمة 👇 أو اكتب جزءا من اسمه للبحث",
      placeholder: "ابحث بالاسم",
      options: (c, env) => [
        ...pickList([...(env.clients || [])].sort(byNewest), { label: clientLabel, q: c.q }).map((x) => ({
          label: x.name, value: x.id, next: afterClient(c), go: () => ({ ctx: { client: asClient(x), clientId: x.id, newClient: false, q: "" } }),
        })),
        { label: "➕ عميل جديد", value: "new", next: "c.name" },
      ],
      onText: (c, text, env) => filterText(env.clients || [], clientLabel, text, (x) => ({ ctx: { client: asClient(x), clientId: x.id, newClient: false, q: "" }, next: afterClient(c) })),
    },
    "c.name": {
      say: "اكتب اسم العميل أو الشركة ✍️",
      input: "text",
      onText: (c, text, env) => {
        const same = (env.clients || []).find((x) => norm(x.name) === norm(text));
        if (same) return { ctx: { client: asClient(same), clientId: same.id, newClient: false }, say: `هذا العميل موجود عندي 👍 ${same.name}`, next: afterClient(c) };
        return { ctx: { client: { name: text.trim() }, newClient: true, clientId: null }, next: isInv(c) ? "c.vat" : "q.ctype" };
      },
    },
    "c.vat": {
      say: "الرقم الضريبي للعميل؟ (15 رقم يبدأ وينتهي بـ 3)",
      placeholder: "3xxxxxxxxxxxxx3",
      options: [{ label: "⏭️ تخطي", value: "skip", next: "c.addr" }],
      onText: (c, text) => {
        const v = text.replace(/\D/g, "");
        if (!/^3\d{13}3$/.test(v)) return { again: true, say: "الرقم الضريبي غير صحيح 🤔 لازم 15 رقم يبدأ وينتهي بـ 3. اكتبه مرة ثانية أو اضغط تخطي." };
        return { ctx: { client: { ...c.client, vat: v } }, next: "c.addr" };
      },
    },
    "c.addr": {
      say: "العنوان الوطني؟ اكتبه في سطر واحد مثل:\n1234، شارع الملك فهد، حي العليا، الرياض، 12345",
      options: [{ label: "⏭️ تخطي", value: "skip", next: "c.save" }],
      onText: (c, text) => ({ ctx: { client: { ...c.client, ...parseAddress(text) } }, next: "c.save" }),
    },
    "q.ctype": {
      say: "تصنيف العميل؟",
      options: CLIENT_TYPES.map((t) => ({ label: t.label, value: t.id, next: "c.save", go: (c) => ({ ctx: { client: { ...c.client, type: t.id } } }) })),
    },
    // a new client goes into the clients list right away
    "c.save": {
      run: async (c, env) => {
        if (!c.newClient || !c.client?.name) return { next: afterClient(c) };
        const saved = await env.db.put("clients", { ...asClient(c.client), type: c.client.type || (c.client.vat ? "company" : "direct") }, env.user);
        await env.refresh("clients");
        return { ctx: { clientId: saved?.id, newClient: false }, say: `حفظت ${c.client.name} في سجل العملاء 💾`, next: afterClient(c) };
      },
    },

    // ======== services
    "svc.pick": {
      say: "اختر الخدمات 👇 (تقدر تختار أكثر من خدمة) أو اكتبها مثل «3 ريلز و 20 صورة»",
      input: "multi",
      placeholder: "اكتب الخدمة",
      options: (c, env) => {
        const mem = clientMemory(env.mem, c.client?.name);
        const same = mem?.lastServices?.length && !c.svcs?.length
          ? [{ label: `⭐ نفس آخر مرة: ${mem.lastServices.map((s) => s.label).join("، ")}`, value: "same", now: true, next: "svc.more", go: () => ({ ctx: { svcs: mem.lastServices.map((s) => ({ ...s, price: null })) } }) }]
          : [];
        return [
          ...same,
          ...serviceCatalog(env).filter((s) => !(c.svcs || []).some((h) => h.key === s.key)).map((s) => ({ label: `${s.ic || "•"} ${s.label}`, value: s.key })),
          { label: "✍️ خدمة أخرى", value: "other", now: true, next: "svc.other" },
        ];
      },
      onMulti: (c, values, env) => {
        const add = values.map((k) => serviceOf(env, k)).filter(Boolean).map((s) => ({ key: s.key, label: s.label, includes: s.includes, fixed: s.fixed, qty: s.fixed ? 1 : null, price: null }));
        if (!add.length) return { again: true, say: "اختر خدمة واحدة على الأقل 🙂" };
        return { ctx: { svcs: addSvcs(c, add) }, next: "svc.more" };
      },
      onText: (c, text, env) => {
        const add = servicesInText(env, text);
        if (!add.length) return { ctx: { unknown: text.trim() }, next: "svc.teach" };
        return { ctx: { svcs: addSvcs(c, add) }, say: `👌 ${add.map((s) => s.label).join("، ")}`, next: "svc.more" };
      },
    },
    // a word the chat does not know: ask once, remember the answer
    "svc.teach": {
      say: "ما عرفت «{word}» 🤔 تقصد أي خدمة؟",
      vars: (c) => ({ word: c.unknown }),
      options: (c, env) => [
        ...serviceCatalog(env).map((s) => ({
          label: s.label, value: s.key, next: "svc.more",
          go: async () => {
            await rememberWord(env.db, env.mem, c.unknown, s.key, env.user);
            const qty = quantitiesNear(c.unknown, c.unknown) || null;
            return { ctx: { svcs: addSvcs(c, [{ key: s.key, label: s.label, includes: s.includes, fixed: s.fixed, qty: s.fixed ? 1 : qty, price: null }]), unknown: "" }, say: `تعلمت 🧠 «${c.unknown}» = ${s.label}` };
          },
        })),
        {
          label: `➕ خدمة جديدة باسم «${c.unknown}»`, value: "new", next: "svc.more",
          go: async () => {
            const s = await rememberService(env.db, env.mem, c.unknown, env.user);
            return { ctx: { svcs: addSvcs(c, [{ key: s.key, label: s.label, qty: null, price: null }]), unknown: "" }, say: `أضفت «${s.label}» لقائمة الخدمات ✍️` };
          },
        },
      ],
    },
    "svc.other": {
      say: "اكتب اسم الخدمة ✍️",
      input: "text",
      onText: async (c, text, env) => {
        const add = servicesInText(env, text);
        if (add.length) return { ctx: { svcs: addSvcs(c, add) }, next: "svc.more" };
        const s = await rememberService(env.db, env.mem, text, env.user);
        return { ctx: { svcs: addSvcs(c, [{ key: s.key, label: s.label, qty: null, price: null }]) }, say: `أضفت «${s.label}» لقائمة الخدمات ✍️ (أحفظها للمرة القادمة)`, next: "svc.more" };
      },
    },
    "svc.more": {
      say: "الخدمات: {list}\nهل تريد خدمة أخرى؟",
      vars: (c) => ({ list: svcList(c) }),
      options: [
        { label: "➕ نعم، خدمة أخرى", value: "yes", next: "svc.pick" },
        { label: "✅ لا، كمل", value: "no", go: (c) => { const i = nextUnpriced(c); return i >= 0 ? { ctx: { i }, next: "svc.qty" } : { next: afterPrices(c) }; } },
      ],
      onText: (c, text) => (yesNo(text) === true ? { next: "svc.pick" } : yesNo(text) === false ? (nextUnpriced(c) >= 0 ? { ctx: { i: nextUnpriced(c) }, next: "svc.qty" } : { next: afterPrices(c) }) : null),
    },
    "svc.qty": {
      say: "كم العدد لـ «{name}»؟",
      vars: (c) => ({ name: cur(c).label }),
      skip: (c) => !!(cur(c).fixed || cur(c).qty),
      next: "svc.price",
      options: (c) => [1, 2, 3, 4, 5, 8, 10, 20].map((n) => ({ label: String(n), value: n, go: () => ({ ctx: { svcs: c.svcs.map((s, j) => (j === c.i ? { ...s, qty: n } : s)) } }) })),
      onText: (c, text) => {
        const n = parseNumber(text);
        if (!n || n <= 0) return null;
        return { ctx: { svcs: c.svcs.map((s, j) => (j === c.i ? { ...s, qty: n } : s)) } };
      },
    },
    "svc.price": {
      say: "سعر الوحدة لـ «{name}» × {qty}؟ (قبل الضريبة)",
      vars: (c) => ({ name: cur(c).label, qty: cur(c).qty || 1 }),
      placeholder: "اكتب السعر",
      options: (c, env) => {
        const s = cur(c);
        const list = listPrice(env, s);
        const last = lastClientPrice(env, c.client?.name, s.key);
        const out = [];
        if (list != null) out.push({ label: `📋 سعر القائمة: ${money(list)}`, value: "list", go: () => priceDone(c, list) });
        if (last != null && last !== list) out.push({ label: `⭐ آخر سعر لهذا العميل: ${money(last)}`, value: "last", go: () => priceDone(c, last) });
        if (s.price != null && s.price !== list && s.price !== last) out.push({ label: `↩️ السعر الحالي: ${money(s.price)}`, value: "keep", go: () => priceDone(c, s.price) });
        if (earlierPrices(env, s, "invoice").length) out.push({ label: "🧾 من فاتورة سابقة", value: "inv", next: "svc.fromInv" });
        if (earlierPrices(env, s, "quote").length) out.push({ label: "💼 من عرض سعر سابق", value: "quote", next: "svc.fromQuote" });
        out.push({ label: "✍️ مبلغ مخصص", value: "custom", next: "svc.custom" });
        return out;
      },
      onText: (c, text) => {
        const n = parseNumber(text);
        return n != null && n >= 0 ? priceDone(c, n) : null;
      },
    },
    "svc.fromInv": {
      say: "أسعار «{name}» في الفواتير السابقة 👇 (قبل الضريبة)",
      vars: (c) => ({ name: cur(c).label }),
      options: (c, env) => earlierPrices(env, cur(c), "invoice").map((p, k) => ({ label: `${money(p.price)} · ${p.from}`, value: k, go: () => priceDone(c, p.price) })),
      onText: (c, text) => { const n = parseNumber(text); return n != null ? priceDone(c, n) : null; },
    },
    "svc.fromQuote": {
      say: "أسعار «{name}» في عروض الأسعار السابقة 👇",
      vars: (c) => ({ name: cur(c).label }),
      options: (c, env) => earlierPrices(env, cur(c), "quote").map((p, k) => ({ label: `${money(p.price)} · ${p.from}`, value: k, go: () => priceDone(c, p.price) })),
      onText: (c, text) => { const n = parseNumber(text); return n != null ? priceDone(c, n) : null; },
    },
    "svc.custom": {
      say: "اكتب سعر الوحدة لـ «{name}» بالريال (قبل الضريبة) ✍️",
      vars: (c) => ({ name: cur(c).label }),
      input: "number",
      onText: (c, text) => { const n = parseNumber(text); return n != null && n >= 0 ? priceDone(c, n) : { again: true, say: "اكتب رقما فقط، مثل 1500" }; },
    },
    // the services of an invoice or quote being fixed
    "svc.manage": {
      say: "الخدمات الحالية:\n{list}\nوش تبي تعدل؟",
      vars: (c) => ({ list: (c.svcs || []).map((s) => `• ${s.label} × ${s.qty || 1} = ${money((s.qty || 1) * (s.price || 0))}`).join("\n") || "لا يوجد" }),
      options: (c) => [
        { label: "➕ إضافة خدمة", value: "add", next: "svc.pick", go: () => ({ ctx: { manage: true } }) },
        ...(c.svcs || []).flatMap((s, i) => [
          { label: `💲 سعر ${s.label}`, value: `p${i}`, next: "svc.price", go: () => ({ ctx: { i, single: true, manage: true } }) },
          ...(!s.fixed ? [{ label: `🔢 عدد ${s.label}`, value: `q${i}`, next: "svc.qty2", go: () => ({ ctx: { i, manage: true } }) }] : []),
          { label: `➖ حذف ${s.label}`, value: `d${i}`, go: () => ({ again: true, ctx: { svcs: c.svcs.filter((_, j) => j !== i) }, say: `حذفت ${s.label} 🗑️` }) },
        ]),
        { label: "✅ تم", value: "done", go: () => ({ ctx: { manage: false }, next: nextUnpriced(c) >= 0 ? "svc.qty" : cont(c, "disc") }) },
      ],
    },
    "svc.qty2": {
      say: "العدد الجديد لـ «{name}»؟",
      vars: (c) => ({ name: cur(c).label }),
      input: "number",
      next: "svc.manage",
      onText: (c, text) => { const n = parseNumber(text); return n > 0 ? { ctx: { svcs: c.svcs.map((s, j) => (j === c.i ? { ...s, qty: n } : s)) } } : null; },
    },

    // ======== discount
    disc: {
      say: "المجموع قبل الخصم {sub}. فيه خصم؟",
      vars: (c) => ({ sub: money((c.svcs || []).reduce((s, x) => s + (x.qty || 1) * (x.price || 0), 0)) }),
      placeholder: "مثل 10% أو 500",
      options: (c) => [
        { label: "لا يوجد خصم", value: "none", go: () => ({ ctx: { discount: { kind: "none" } }, next: afterDisc(c) }) },
        { label: "٪ نسبة", value: "pct", next: "disc.val", go: () => ({ ctx: { discount: { kind: "pct" } } }) },
        { label: "💵 مبلغ", value: "amount", next: "disc.val", go: () => ({ ctx: { discount: { kind: "amount" } } }) },
      ],
      onText: (c, text) => {
        if (yesNo(text) === false) return { ctx: { discount: { kind: "none" } }, next: afterDisc(c) };
        const n = parseNumber(text);
        if (n == null) return null;
        return { ctx: { discount: { kind: /%|٪|نسبه|بالميه/.test(text) ? "pct" : "amount", value: n } }, next: afterDisc(c) };
      },
    },
    "disc.val": {
      say: "كم {what}؟",
      vars: (c) => ({ what: c.discount?.kind === "pct" ? "النسبة %" : "مبلغ الخصم بالريال" }),
      input: "number",
      onText: (c, text) => {
        const n = parseNumber(text);
        if (n == null || n < 0 || (c.discount?.kind === "pct" && n > 100)) return { again: true, say: "اكتب رقما صحيحا 🙂" };
        return { ctx: { discount: { ...c.discount, value: n } }, next: afterDisc(c) };
      },
    },

    // ======== invoices
    "inv.menu": {
      say: "فاتورة… 👌 وش تبي بالضبط؟",
      options: [
        { label: "🆕 فاتورة جديدة", value: "new", next: "c.kind", go: () => ({ ctx: { mode: "new", svcs: [] } }) },
        { label: "✏️ تعديل فاتورة", value: "edit", next: "inv.pickEdit", go: () => ({ ctx: { q: "" } }) },
        { label: "💸 فاتورة استحقاق (تحصيل)", value: "collect", next: "col.pick", go: () => ({ ctx: { q: "" } }) },
        { label: "🔁 تحويل عرض سعر إلى فاتورة", value: "convert", next: "conv.src" },
        { label: "📌 تغيير حالة فاتورة", value: "status", next: "st.pick", go: () => ({ ctx: { q: "" } }) },
        { label: "📎 أرفق فاتورة وتعلم منها", value: "learn", next: "file.ask", go: () => ({ ctx: { mode: "learn" } }) },
      ],
    },
    "inv.type": {
      say: "نوع الفاتورة؟ (أقترح: {suggest})",
      vars: (c, env) => ({ suggest: TYPE_LABEL[suggestType(env, c.client)] }),
      options: (c, env) => {
        const sug = suggestType(env, c.client);
        const ids = ["standard", "simplified", "plain"].sort((a, b) => (a === sug ? -1 : b === sug ? 1 : 0));
        return ids.map((id) => ({
          label: `${id === sug ? "⭐ " : ""}${TYPE_LABEL[id]}`, value: id,
          go: () => {
            // the prices in ctx stay before VAT; only the label changes
            const ctx = { invType: id };
            const next = c.back || (c.mode === "prefill" ? "pay.full" : c.svcs?.length ? "svc.more" : "svc.pick");
            return { ctx, next };
          },
        }));
      },
    },
    "pay.full": {
      say: "الإجمالي شامل الضريبة {total}.\nهل دفع العميل المبلغ كامل؟",
      vars: (c, env) => ({ total: money(previewTotals(c, env).total) }),
      options: [
        { label: "✅ نعم، دفع كامل", value: "full", next: "pay.method", go: () => ({ ctx: { pay: { full: true } } }) },
        { label: "💳 دفع جزء", value: "part", next: "pay.paid" },
        { label: "⏳ لم يدفع بعد", value: "none", next: "pay.plan", go: () => ({ ctx: { pay: { full: false, paid: 0 } } }) },
      ],
      onText: (c, text) => (yesNo(text) === true ? { ctx: { pay: { full: true } }, next: "pay.method" } : yesNo(text) === false ? { next: "pay.paid" } : null),
    },
    "pay.paid": {
      say: "المبلغ المستحق {total}.\nكم المبلغ المدفوع؟",
      vars: (c, env) => ({ total: money(previewTotals(c, env).total) }),
      options: (c, env) => {
        const t = previewTotals(c, env).total;
        return [50, 30, 25].map((p) => ({ label: `${p}% = ${money((t * p) / 100)}`, value: p, go: () => paidAnswer(c, env, r2((t * p) / 100)) }));
      },
      onText: (c, text, env) => { const n = parseNumber(text); return n != null ? paidAnswer(c, env, n) : null; },
    },
    "pay.plan": {
      say: "المتبقي {rest}. كيف يسدد؟",
      vars: (c, env) => ({ rest: money(previewTotals(c, env).total - (c.pay?.paid || 0)) }),
      options: (c) => [
        { label: "دفعة واحدة", value: 1, next: "pay.due", go: () => ({ ctx: { pay: { ...c.pay, parts: 1 } } }) },
        ...[2, 3, 4].map((n) => ({ label: `${n} دفعات`, value: n, next: "pay.every", go: () => ({ ctx: { pay: { ...c.pay, parts: n } } }) })),
      ],
      onText: (c, text) => { const n = parseNumber(text); return n > 0 && n <= 12 ? { ctx: { pay: { ...c.pay, parts: n } }, next: n > 1 ? "pay.every" : "pay.due" } : null; },
    },
    "pay.every": {
      say: "كل كم يوم دفعة؟",
      options: (c) => [[7, "كل أسبوع"], [14, "كل أسبوعين"], [30, "كل شهر"]].map(([d, l]) => ({ label: l, value: d, next: "pay.due", go: () => ({ ctx: { pay: { ...c.pay, every: d } } }) })),
      onText: (c, text) => { const n = parseNumber(text); return n > 0 ? { ctx: { pay: { ...c.pay, every: n } }, next: "pay.due" } : null; },
    },
    "pay.due": {
      say: "{what}",
      vars: (c) => ({ what: (c.pay?.parts || 1) > 1 ? "متى تستحق أول دفعة؟ 📅" : "متى يستحق المبلغ المتبقي؟ 📅" }),
      placeholder: "مثل 2026-12-20",
      options: (c, env) => {
        const mem = clientMemory(env.mem, c.client?.name)?.dueDays;
        const days = [...new Set([mem, 7, 14, 30].filter(Boolean))];
        const from = c.issueDate || ksaDate(0);
        return days.map((d) => ({ label: `${d === mem ? "⭐ " : ""}بعد ${d} يوم (${addDaysISO(from, d)})`, value: d, next: "pay.method", go: () => ({ ctx: { pay: { ...c.pay, due: addDaysISO(from, d) }, dueDate: addDaysISO(from, d) } }) }));
      },
      onText: (c, text) => {
        const d = parseDate(text);
        return d ? { ctx: { pay: { ...c.pay, due: d }, dueDate: d }, next: "pay.method" } : { again: true, say: "ما فهمت التاريخ 📅 اكتب مثلا 2026-12-20" };
      },
    },
    "pay.method": {
      say: "طريقة الدفع؟",
      options: (c, env) => {
        const mem = clientMemory(env.mem, c.client?.name)?.payMethod || env.mem?.defaults?.payMethod;
        const list = [...PAY_METHODS].sort((a, b) => (a === mem ? -1 : b === mem ? 1 : 0));
        return list.map((m) => ({ label: `${m === mem ? "⭐ " : ""}${m}`, value: m, go: () => ({ ctx: { payMethod: m }, next: afterPay(c) }) }));
      },
      onText: (c, text) => ({ ctx: { payMethod: text.trim() }, next: afterPay(c) }),
    },
    "d.issue": {
      say: "تاريخ إصدار الفاتورة؟ 📅",
      next: "d.supply",
      options: dateOpts("issueDate"),
      onText: dateText("issueDate", "d.supply"),
    },
    "d.supply": {
      say: "تاريخ التوريد (تنفيذ الخدمة)؟",
      next: "d.due",
      options: [
        { label: "نفس تاريخ الإصدار", value: "same", go: (c) => ({ ctx: { supplyDate: c.issueDate || ksaDate(0) } }) },
        ...dateOpts("supplyDate").slice(2),
      ],
      onText: dateText("supplyDate", "d.due"),
    },
    "d.due": {
      say: "تاريخ الاستحقاق؟",
      skip: (c) => c.invType === "simplified" || c.pay?.full || !!c.pay?.due,
      next: (c) => cont(c, "inv.subject"),
      options: (c, env) => {
        const mem = clientMemory(env.mem, c.client?.name)?.dueDays;
        const days = [...new Set([mem, 7, 14, 30].filter(Boolean))];
        return [
          ...days.map((d) => ({ label: `${d === mem ? "⭐ " : ""}بعد ${d} يوم`, value: d, go: () => ({ ctx: { dueDate: addDaysISO(c.issueDate || ksaDate(0), d) } }) })),
          { label: "بدون تاريخ استحقاق", value: "none", go: () => ({ ctx: { dueDate: "" } }) },
        ];
      },
      onText: dateText("dueDate", (c) => cont(c, "inv.subject")),
    },
    "inv.subject": {
      say: "موضوع الفاتورة؟ (يظهر تحت العنوان)",
      next: (c) => cont(c, "inv.status"),
      options: (c) => [
        ...(c.svcs?.length ? [{ label: `📝 ${c.svcs.map((s) => s.label).join(" و")}`.slice(0, 80), value: "auto", go: () => ({ ctx: { subject: c.svcs.map((s) => s.label).join(" و") } }) }] : []),
        { label: "بدون موضوع", value: "none", go: () => ({ ctx: { subject: "" } }) },
      ],
      onText: (c, text) => ({ ctx: { subject: text.trim() }, next: cont(c, "inv.status") }),
    },
    "inv.status": {
      say: "حالة الفاتورة؟",
      next: "inv.summary",
      options: (c) => {
        const sug = c.pay?.full ? "paid" : "draft";
        return INVOICE_STATUSES.map((s) => ({ label: `${s.id === sug ? "⭐ " : ""}${{ draft: "📝", issued: "📤", paid: "✅" }[s.id]} ${s.label}`, value: s.id, go: () => ({ ctx: { status: s.id } }) }));
      },
    },
    "inv.summary": {
      say: "راجع الفاتورة 👀",
      card: (c, env) => ({ title: c.target ? "تعديل الفاتورة" : "فاتورة جديدة", rows: invoiceRows(buildInvoice(c, env)) }),
      options: (c) => [
        { label: c.target ? "✅ احفظ التعديلات" : "✅ أنشئ الفاتورة", value: "ok", next: "inv.save" },
        { label: "✏️ عدّل شيء", value: "fix", next: "inv.fix" },
        { label: "❌ إلغاء", value: "cancel", next: "root", go: () => ({ ctx: { back: null }, say: "ألغيت، ولا شيء انحفظ 👍" }) },
      ],
    },
    "inv.fix": {
      say: "وش تبي تعدل؟",
      options: () => {
        const to = (label, value, next, extra = {}) => ({ label, value, next, go: () => ({ ctx: { back: "inv.summary", ...extra } }) });
        return [
          to("👤 العميل", "client", "c.kind"),
          to("🧾 نوع الفاتورة", "type", "inv.type"),
          to("🛠️ الخدمات والأسعار", "svcs", "svc.manage", { manage: true }),
          to("🏷️ الخصم", "disc", "disc"),
          to("💳 الدفع", "pay", "pay.full", { pay: null }),
          to("📅 التواريخ", "dates", "d.issue"),
          to("📝 الموضوع", "subject", "inv.subject"),
          to("📌 الحالة", "status", "inv.status"),
          { label: "↩️ رجوع للملخص", value: "back", next: "inv.summary" },
        ];
      },
    },
    "inv.save": {
      run: async (c, env) => {
        const base = c.target ? await loadInvoice(env, c.target) : null;
        const inv = buildInvoice(c, env, base);
        const saved = await env.db.put("invoices", inv, env.user);
        await env.refresh("invoices");
        await learnFrom(env, c);
        return {
          ctx: { target: saved.id, back: null, mode: "edit" },
          say: c.target ? `حفظت التعديلات على ${saved.number} ✅` : `تم ✅ أنشأت ${TYPE_LABEL[saved.type]} رقم ${saved.number}`,
          card: { title: saved.number, rows: invoiceRows(saved), file: true },
          next: "inv.done",
        };
      },
    },
    "inv.done": {
      say: "وش تبي بعدها؟",
      options: async (c, env) => {
        const inv = await loadInvoice(env, c.target);
        if (!inv) return [{ label: "🏠 القائمة", value: "home", next: "root" }];
        const ps = paymentSummary(inv);
        return [
          { label: "⬇️ تنزيل PDF", value: "pdf", go: async () => { await env.act.invoicePdf(inv); return { again: true, say: "نزلت الملف 📄" }; } },
          { label: "🖊️ فتح في المحرر", value: "open", go: () => { env.act.open(`/invoice/${inv.id}`); return { again: true }; } },
          ...(ps.remaining > 0 && ps.paid > 0 ? [{ label: "💸 فاتورة تحصيل", value: "collect", next: "col.which" }] : []),
          ...(inv.status === "draft" ? [{ label: "📤 اعتبرها صادرة", value: "issue", go: async () => { await env.db.put("invoices", { ...inv, status: "issued" }, env.user); await env.refresh("invoices"); return { again: true, say: `صارت ${inv.number} صادرة 📤` }; } }] : []),
          { label: "🏠 القائمة", value: "home", next: "root", go: () => ({ ctx: {} }) },
        ];
      },
    },
    "inv.pickEdit": {
      say: "أي فاتورة؟ 👇 (أو اكتب الرقم أو اسم العميل)",
      placeholder: "ابحث",
      options: (c, env) => pickList([...(env.invoices || [])].filter((i) => !i.archived).sort(byNewest), { label: invLabel, q: c.q }).map((inv) => ({
        label: invLabel(inv), value: inv.id, go: () => editInvoice(inv),
      })),
      onText: (c, text, env) => filterText((env.invoices || []).filter((i) => !i.archived), invLabel, text, editInvoice),
    },
    "inv.warn": {
      say: "⚠️ الفاتورة {number} حالتها «{status}». تعديلها يغير مستندا أرسلته للعميل. متأكد؟",
      vars: (c, env) => { const inv = (env.invoices || []).find((i) => i.id === c.target); return { number: inv?.number || "", status: invoiceStatusLabel(inv?.status) }; },
      options: [
        { label: "نعم، كمل", value: "yes", next: "inv.fix" },
        { label: "لا", value: "no", next: "root", go: () => ({ ctx: {} }) },
      ],
    },

    // ======== collection invoice (payment due)
    "col.pick": {
      say: "أي فاتورة عليها مبلغ متبقي؟ 👇",
      options: (c, env) => {
        const open = (env.invoices || []).filter((i) => !i.archived && paymentSummary(i).remaining > 0).sort(byNewest);
        const list = pickList(open, { label: invLabel, q: c.q });
        if (!list.length) return [{ label: "🏠 لا يوجد، رجوع للقائمة", value: "home", next: "root" }];
        return list.map((inv) => ({ label: `${invLabel(inv)} · متبقي ${money(paymentSummary(inv).remaining)}`, value: inv.id, next: "col.which", go: () => ({ ctx: { target: inv.id, q: "" } }) }));
      },
      onText: (c, text, env) => filterText((env.invoices || []).filter((i) => paymentSummary(i).remaining > 0), invLabel, text, (inv) => ({ ctx: { target: inv.id, q: "" }, next: "col.which" })),
    },
    "col.which": {
      say: "الفاتورة {number}: الإجمالي {total} · المدفوع {paid} · المتبقي {rest}\nفاتورة التحصيل بأي مبلغ؟",
      vars: (c, env) => { const inv = (env.invoices || []).find((i) => i.id === c.target) || {}; const ps = paymentSummary(inv); return { number: inv.number, total: money(ps.total), paid: money(ps.paid), rest: money(ps.remaining) }; },
      options: (c, env) => {
        const inv = (env.invoices || []).find((i) => i.id === c.target);
        if (!inv) return [];
        const ps = paymentSummary(inv);
        const unpaid = (inv.installments || []).map((x, i) => ({ x, i })).filter(({ x }) => !x.paid);
        return [
          ...unpaid.map(({ x, i }) => ({ label: `💸 ${x.label} · ${money(x.amount)}${x.due ? ` · تستحق ${x.due}` : ""}`, value: `i${i}`, next: "col.make", go: () => ({ ctx: { colIndex: i, colAmount: null } }) })),
          ...(unpaid.length !== 1 ? [{ label: `كامل المتبقي ${money(ps.remaining)}`, value: "all", next: "col.make", go: () => ({ ctx: { colIndex: null, colAmount: ps.remaining } }) }] : []),
          { label: "✍️ مبلغ آخر", value: "other", next: "col.amount" },
        ];
      },
    },
    "col.amount": {
      say: "كم المبلغ المطلوب في فاتورة التحصيل؟",
      input: "number",
      onText: (c, text, env) => {
        const inv = (env.invoices || []).find((i) => i.id === c.target);
        const n = parseNumber(text);
        const rest = paymentSummary(inv).remaining;
        if (!n || n <= 0) return null;
        if (n > rest) return { again: true, say: `المبلغ أكبر من المتبقي (${money(rest)}) 🤔` };
        return { ctx: { colIndex: null, colAmount: n }, next: "col.make" };
      },
    },
    "col.make": {
      run: async (c, env) => {
        let inv = await loadInvoice(env, c.target);
        let index = c.colIndex;
        if (index == null) {
          ({ inv, index } = ensureInstallment(inv, c.colAmount));
          inv = await env.db.put("invoices", inv, env.user);
          await env.refresh("invoices");
        }
        await env.act.collectionPdf(inv, index);
        const x = inv.installments[index];
        return { ctx: { colIndex: index }, say: `جاهزة ✅ فاتورة التحصيل ${inv.number}-${index + 1} بمبلغ ${money(x.amount)}`, next: "col.done" };
      },
    },
    "col.done": {
      say: "وش بعدها؟",
      options: (c, env) => [
        { label: "⬇️ تنزيلها مرة ثانية", value: "again", go: async () => { const inv = await loadInvoice(env, c.target); await env.act.collectionPdf(inv, c.colIndex); return { again: true }; } },
        {
          label: "✅ العميل دفعها", value: "paid", next: "inv.done",
          go: async () => {
            const inv = await loadInvoice(env, c.target);
            const installments = inv.installments.map((x, i) => (i === c.colIndex ? { ...x, paid: true, paidDate: ksaDate(0) } : x));
            const next = { ...inv, installments };
            if (paymentSummary(next).full) next.status = "paid";
            await env.db.put("invoices", next, env.user);
            await env.refresh("invoices");
            return { say: `سجلت الدفعة ✅ المتبقي الآن ${money(paymentSummary(next).remaining)}` };
          },
        },
        { label: "🖊️ فتح الفاتورة", value: "open", go: () => { env.act.open(`/invoice/${c.target}`); return { again: true }; } },
        { label: "🏠 القائمة", value: "home", next: "root", go: () => ({ ctx: {} }) },
      ],
    },

    // ======== status
    "st.pick": {
      say: "أي فاتورة؟ 👇",
      options: (c, env) => pickList([...(env.invoices || [])].filter((i) => !i.archived).sort(byNewest), { label: invLabel, q: c.q }).map((inv) => ({
        label: invLabel(inv), value: inv.id, next: "st.set", go: () => ({ ctx: { target: inv.id, q: "" } }),
      })),
      onText: (c, text, env) => filterText(env.invoices || [], invLabel, text, (inv) => ({ ctx: { target: inv.id, q: "" }, next: "st.set" })),
    },
    "st.set": {
      say: "الفاتورة {number} حالتها الآن «{status}». الحالة الجديدة؟",
      vars: (c, env) => { const inv = (env.invoices || []).find((i) => i.id === c.target) || {}; return { number: inv.number, status: invoiceStatusLabel(inv.status) }; },
      options: INVOICE_STATUSES.map((s) => ({ label: `${{ draft: "📝", issued: "📤", paid: "✅" }[s.id]} ${s.label}`, value: s.id, next: s.id === "paid" ? "st.paid" : "st.save", go: () => ({ ctx: { newStatus: s.id } }) })),
    },
    "st.paid": {
      say: "كم دفع العميل؟ (المتبقي {rest})",
      vars: (c, env) => ({ rest: money(paymentSummary((env.invoices || []).find((i) => i.id === c.target) || {}).remaining) }),
      options: [{ label: "✅ كامل المبلغ", value: "full", next: "st.save", go: () => ({ ctx: { stPaid: "full" } }) }],
      onText: (c, text) => { const n = parseNumber(text); return n > 0 ? { ctx: { stPaid: n }, next: "st.save" } : null; },
    },
    "st.save": {
      run: async (c, env) => {
        const inv = await loadInvoice(env, c.target);
        let next = { ...inv, status: c.newStatus };
        if (c.newStatus === "paid") {
          if ((inv.installments || []).length) {
            if (c.stPaid === "full") next.installments = inv.installments.map((x) => (x.paid ? x : { ...x, paid: true, paidDate: ksaDate(0) }));
            else ({ inv: next } = { inv: payInstallments(next, c.stPaid) });
          } else {
            next.paid = c.stPaid === "full" ? invoiceTotals(inv).total : r2((Number(inv.paid) || 0) + Number(c.stPaid));
          }
          if (!paymentSummary(next).full) next.status = "issued";
        }
        await env.db.put("invoices", next, env.user);
        await env.refresh("invoices");
        const ps = paymentSummary(next);
        return { ctx: { stPaid: null }, say: `تم ✅ ${inv.number} صارت «${invoiceStatusLabel(next.status)}»${ps.remaining > 0 ? ` · المتبقي ${money(ps.remaining)}` : ""}`, next: "inv.done" };
      },
    },

    // ======== quote to invoice
    "conv.src": {
      say: "من وين العرض؟",
      options: [
        { label: "📂 من العروض المحفوظة", value: "saved", next: "conv.pick", go: () => ({ ctx: { q: "" } }) },
        { label: "📎 أرفق ملف العرض", value: "file", next: "file.ask", go: () => ({ ctx: { mode: "convert" } }) },
      ],
    },
    "conv.pick": {
      say: "أي عرض سعر؟ 👇",
      options: (c, env) => pickList(quotesWithData(env), { label: quoteLabel, q: c.q }).map((q) => ({ label: quoteLabel(q), value: q.id, next: "conv.make", go: () => ({ ctx: { quoteId: q.id, q: "" } }) })),
      onText: (c, text, env) => filterText(quotesWithData(env), quoteLabel, text, (q) => ({ ctx: { quoteId: q.id, q: "" }, next: "conv.make" })),
    },
    "conv.make": {
      run: async (c, env) => {
        const q = (env.quotes || []).find((x) => x.id === c.quoteId) || await env.db.get("quotes", c.quoteId);
        const inv = await env.db.put("invoices", invoiceFromQuote(q, env), env.user);
        await env.refresh("invoices");
        const known = (env.clients || []).find((x) => norm(x.name) === norm(inv.buyer?.name));
        const ctx = { ...ctxFromInvoice({ ...inv, buyer: known ? { ...inv.buyer, ...asClient(known) } : inv.buyer }), doc: "invoice", mode: "prefill", target: inv.id, pay: null, back: null };
        return { ctx, say: `حولت العرض ${q.data?.quote_no || ""} إلى مسودة فاتورة ${inv.number} 🔁 باقي أسئلة الدفع والتواريخ.`, next: "inv.type" };
      },
    },

    // ======== files
    "file.ask": {
      say: "أرسل الملف 📎 (PDF من التطبيق أو أي فاتورة / عرض سعر)",
      input: "file",
      options: [{ label: "❌ إلغاء", value: "cancel", next: "root" }],
      onFile: async (c, file, env) => {
        const r = await env.act.readFile(file);
        if (r?.kind === "quote") {
          const have = (env.quotes || []).find((q) => q.data?.quote_no && q.data.quote_no === r.data.quote_no);
          return { ctx: { qfound: r.data, quoteId: have?.id || null }, next: "fq.show" };
        }
        if (r?.kind === "invoice") return { ctx: { found: r.found }, next: "learn.show" };
        return { next: "learn.claude" };
      },
    },
    "learn.claude": {
      say: "ما أقدر أقرأ هذا الملف بدون ذكاء اصطناعي 🤷‍♂️\nافتح Claude باشتراكك، أرفق الملف هناك، ثم انسخ رده والصقه هنا.",
      options: [
        { label: "🤖 افتح Claude", value: "claude", claude: INVOICE_FULL_PROMPT, next: "learn.paste" },
        { label: "❌ إلغاء", value: "cancel", next: "root" },
      ],
    },
    "learn.paste": {
      say: "الصق رد Claude هنا 👇",
      input: "text",
      placeholder: "الصق الرد",
      onText: (c, text) => {
        try { return { ctx: { found: parseFullReply(text) }, next: "learn.show" }; } catch (e) { return { again: true, say: `⚠️ ${e.message}` }; }
      },
    },
    "learn.show": {
      say: "هذا اللي قرأته من الملف 👀 وش أسوي فيه؟",
      card: (c) => ({ title: c.found?.number || "ملف", rows: foundRows(c.found) }),
      options: (c, env) => {
        const f = c.found || {};
        return [
          ...(f.buyer?.name ? [{ label: "💾 احفظ العميل", value: "client", go: async () => { await saveFoundClient(env, f.buyer); return { again: true, say: `حفظت ${f.buyer.name} في سجل العملاء 💾` }; } }] : []),
          ...(f.items?.length ? [{ label: "🧠 احفظ الخدمات والأسعار", value: "prices", go: async () => ({ again: true, say: await saveFoundPrices(env, f) }) }] : []),
          ...(f.items?.length ? [{ label: "🧾 فاتورة جديدة بنفس البيانات", value: "copy", next: "inv.type", go: () => ({ ctx: { ...ctxFromFound(f, env), doc: "invoice", mode: "prefill", target: null } }) }] : []),
          { label: "✅ انتهينا", value: "done", next: "root", go: () => ({ ctx: {} }) },
        ];
      },
    },
    "fq.show": {
      say: "هذا عرض سعر من التطبيق 💼 {state}",
      vars: (c) => ({ state: c.quoteId ? "وهو موجود في سجل العروض." : "وغير موجود في سجل العروض." }),
      card: (c) => ({ title: c.qfound?.quote_no, rows: [["العميل", c.qfound?.client || "—"], ["الموضوع", c.qfound?.subtitle || "—"], ["التاريخ", c.qfound?.issue_date || "—"]] }),
      options: (c, env) => [
        { label: "🧾 حوله لفاتورة", value: "convert", go: async () => ({ ctx: { quoteId: c.quoteId || await saveFoundQuote(env, c.qfound) }, next: "conv.make" }) },
        ...(c.quoteId ? [{ label: "🖊️ افتحه في المحرر", value: "open", go: () => { env.act.open(`/quote/${c.quoteId}`); return { again: true }; } }]
          : [{ label: "💾 احفظه في سجل العروض", value: "save", go: async () => { const id = await saveFoundQuote(env, c.qfound); return { again: true, ctx: { quoteId: id }, say: "حفظته في سجل العروض 💾" }; } }]),
        { label: "🏠 القائمة", value: "home", next: "root", go: () => ({ ctx: {} }) },
      ],
    },

    // ======== quotes
    "q.menu": {
      say: "عرض سعر… 💼 وش تبي؟",
      options: [
        { label: "🆕 عرض جديد", value: "new", next: "c.kind", go: () => ({ ctx: { mode: "new", svcs: [] } }) },
        { label: "📦 من باقة", value: "pkg", next: "q.pickPkg" },
        { label: "📑 نسخ عرض سابق لعميل آخر", value: "copy", next: "q.pickCopy", go: () => ({ ctx: { q: "" } }) },
        { label: "✏️ تعديل عرض", value: "edit", next: "q.pickEdit", go: () => ({ ctx: { q: "" } }) },
        { label: "🔁 تحويل عرض إلى فاتورة", value: "convert", next: "conv.src", go: () => ({ ctx: { doc: "invoice" } }) },
        { label: "📎 أرفق عرض سعر", value: "attach", next: "file.ask", go: () => ({ ctx: { mode: "learn" } }) },
      ],
    },
    "q.valid": {
      say: "صلاحية العرض؟",
      next: (c) => cont(c, "q.summary"),
      options: (c, env) => {
        const d = env.mem?.defaults?.validDays;
        return [...new Set([d, 7, 14, 30].filter(Boolean))].map((n) => ({ label: `${n === d ? "⭐ " : ""}${n} أيام`, value: n, go: () => ({ ctx: { validDays: n } }) }));
      },
      onText: (c, text) => { const n = parseNumber(text); return n > 0 ? { ctx: { validDays: n }, next: cont(c, "q.summary") } : null; },
    },
    "q.summary": {
      say: "راجع العرض 👀",
      card: (c, env) => ({ title: c.target ? "تعديل العرض" : "عرض سعر جديد", rows: quoteRows(c, env) }),
      options: (c) => [
        { label: c.target ? "✅ احفظ التعديلات" : "✅ أنشئ العرض", value: "ok", next: "q.save" },
        { label: "✏️ عدّل شيء", value: "fix", next: "q.fix" },
        { label: "❌ إلغاء", value: "cancel", next: "root", go: () => ({ ctx: { back: null }, say: "ألغيت، ولا شيء انحفظ 👍" }) },
      ],
    },
    "q.fix": {
      say: "وش تبي تعدل؟",
      options: () => {
        const to = (label, value, next, extra = {}) => ({ label, value, next, go: () => ({ ctx: { back: "q.summary", ...extra } }) });
        return [
          to("👤 العميل", "client", "c.kind"),
          to("🛠️ الخدمات والأسعار", "svcs", "svc.manage", { manage: true }),
          to("🏷️ الخصم", "disc", "disc"),
          to("⏳ الصلاحية", "valid", "q.valid"),
          { label: "↩️ رجوع للملخص", value: "back", next: "q.summary" },
        ];
      },
    },
    "q.save": {
      run: async (c, env) => {
        let saved;
        if (c.target) {
          const q = (env.quotes || []).find((x) => x.id === c.target) || await env.db.get("quotes", c.target);
          saved = await env.db.put("quotes", applyQuoteEdits(q, c, env), env.user);
        } else {
          saved = await env.db.put("quotes", newQuoteRecord({ ...c, issueDate: c.issueDate || todayISO() }, env), env.user);
        }
        await env.refresh("quotes");
        await learnFrom(env, c);
        if (c.validDays) await rememberDefaults(env.db, env.mem, { validDays: c.validDays }, env.user);
        return { ctx: { target: saved.id, back: null }, say: `تم ✅ ${c.target ? "حفظت التعديلات على" : "أنشأت"} عرض السعر ${saved.data.quote_no}`, card: { title: saved.data.quote_no, rows: [["العميل", saved.data.client], ["الإجمالي شامل الضريبة", money(saved.total)]], file: true }, next: "q.done" };
      },
    },
    "q.done": {
      say: "وش تبي بعدها؟",
      options: (c, env) => [
        { label: "⬇️ تنزيل PDF", value: "pdf", go: async () => { const q = (env.quotes || []).find((x) => x.id === c.target) || await env.db.get("quotes", c.target); await env.act.quotePdf(q); return { again: true, say: "نزلت الملف 📄" }; } },
        { label: "🖊️ فتح في المحرر", value: "open", go: () => { env.act.open(`/quote/${c.target}`); return { again: true }; } },
        { label: "🧾 حوله لفاتورة", value: "convert", next: "conv.make", go: () => ({ ctx: { quoteId: c.target, doc: "invoice" } }) },
        { label: "🏠 القائمة", value: "home", next: "root", go: () => ({ ctx: {} }) },
      ],
    },
    "q.pickPkg": {
      say: "أي باقة؟ 📦",
      options: (c, env) => {
        const list = (env.packages?.packages || []).filter((p) => p.title);
        if (!list.length) return [{ label: "لا توجد باقات بعد (تضاف من لوحة التحكم) · رجوع", value: "none", next: "q.menu" }];
        return list.map((p) => ({ label: `📦 ${p.title}${p.price ? ` · ${money(p.price)}` : ""}`, value: p.id, next: "c.kind", go: () => ({ ctx: { pkgId: p.id, doc: "quote", back: "q.pkgMake" } }) }));
      },
    },
    "q.pkgMake": {
      run: async (c, env) => {
        const pkg = env.packages.packages.find((p) => p.id === c.pkgId);
        const saved = await env.db.put("quotes", quoteFromPackageData(pkg, c.client?.name, env, todayISO()), env.user);
        await env.refresh("quotes");
        return { ctx: { target: saved.id, back: null }, say: `تم ✅ عرض ${pkg.title} لـ ${saved.data.client} (${saved.data.quote_no})`, next: "q.done" };
      },
    },
    "q.pickCopy": {
      say: "أي عرض تبي تنسخه؟ 👇",
      options: (c, env) => pickList(quotesWithData(env), { label: quoteLabel, q: c.q }).map((q) => ({ label: quoteLabel(q), value: q.id, next: "c.kind", go: () => ({ ctx: { srcQuote: q.id, doc: "quote", back: "q.copyMake", q: "" } }) })),
      onText: (c, text, env) => filterText(quotesWithData(env), quoteLabel, text, (q) => ({ ctx: { srcQuote: q.id, doc: "quote", back: "q.copyMake", q: "" }, next: "c.kind" })),
    },
    "q.copyMake": {
      run: async (c, env) => {
        const src = (env.quotes || []).find((x) => x.id === c.srcQuote);
        const saved = await env.db.put("quotes", copyQuoteFor(src, c.client.name, env, todayISO()), env.user);
        await env.refresh("quotes");
        return { ctx: { target: saved.id, back: null }, say: `تم ✅ نسخت العرض لـ ${c.client.name} (${saved.data.quote_no})`, next: "q.done" };
      },
    },
    "q.pickEdit": {
      say: "أي عرض؟ 👇",
      options: (c, env) => pickList(quotesWithData(env), { label: quoteLabel, q: c.q }).map((q) => ({ label: quoteLabel(q), value: q.id, next: "q.fix", go: () => ({ ctx: { ...ctxFromQuote(q, env), doc: "quote", mode: "edit", target: q.id, q: "" } }) })),
      onText: (c, text, env) => filterText(quotesWithData(env), quoteLabel, text, (q) => ({ ctx: { ...ctxFromQuote(q, env), doc: "quote", mode: "edit", target: q.id, q: "" }, next: "q.fix" })),
    },

    // ======== what it learned
    "mem.show": {
      say: "هذا اللي تعلمته 🧠\n• كلمات: {words}\n• عملاء لهم أسعار محفوظة: {clients}\n• خدمات أضفتها: {svcs}",
      vars: (c, env) => ({
        words: Object.keys(env.mem.words).length || "لا يوجد",
        clients: Object.keys(env.mem.clients).length || "لا يوجد",
        svcs: env.mem.services.map((s) => s.label).join("، ") || "لا يوجد",
      }),
      options: [
        { label: "🔤 الكلمات", value: "words", next: "mem.words" },
        { label: "👤 أسعار العملاء", value: "clients", next: "mem.clients" },
        { label: "✳️ الخدمات المضافة", value: "svcs", next: "mem.svcs" },
        { label: "🧹 امسح كل شيء", value: "clear", next: "mem.clear" },
        { label: "🏠 القائمة", value: "home", next: "root" },
      ],
    },
    "mem.words": {
      say: "اضغط على كلمة لحذفها 🗑️",
      options: (c, env) => [
        ...Object.entries(env.mem.words).map(([w, key]) => ({
          label: `🗑️ «${w}» = ${serviceOf(env, key)?.label || key}`, value: w,
          go: async () => { await forgetWord(env.db, env.mem, w, env.user); return { again: true, say: `نسيت «${w}» ✅` }; },
        })),
        { label: "↩️ رجوع", value: "back", next: "mem.show" },
      ],
    },
    "mem.clients": {
      say: "أي عميل؟ 👇",
      options: (c, env) => [
        ...Object.values(env.mem.clients).map((m) => ({ label: `👤 ${m.name}`, value: m.name, next: "mem.client", go: () => ({ ctx: { memClient: m.name } }) })),
        { label: "↩️ رجوع", value: "back", next: "mem.show" },
      ],
    },
    "mem.client": {
      say: "{name}: {info}\nاضغط على سعر لتصحيحه ✏️",
      vars: (c, env) => {
        const m = clientMemory(env.mem, c.memClient) || {};
        return { name: c.memClient, info: [m.invType && TYPE_LABEL[m.invType], m.payMethod, m.dueDays && `يستحق بعد ${m.dueDays} يوم`].filter(Boolean).join(" · ") || "—" };
      },
      options: (c, env) => {
        const m = clientMemory(env.mem, c.memClient) || {};
        return [
          ...Object.entries(m.prices || {}).map(([key, p]) => ({ label: `✏️ ${serviceOf(env, key)?.label || key}: ${money(p)}`, value: key, next: "mem.price", go: () => ({ ctx: { memKey: key } }) })),
          { label: "🗑️ انسَ هذا العميل", value: "forget", next: "mem.clients", go: async () => { await forgetClient(env.db, env.mem, c.memClient); return { say: `نسيت ${c.memClient} ✅` }; } },
          { label: "↩️ رجوع", value: "back", next: "mem.clients" },
        ];
      },
    },
    "mem.price": {
      say: "السعر الصحيح لـ «{svc}»؟ (قبل الضريبة)",
      vars: (c, env) => ({ svc: serviceOf(env, c.memKey)?.label || c.memKey }),
      options: (c, env) => [{ label: "🗑️ احذف هذا السعر", value: "del", next: "mem.client", go: async () => { await forgetClientPrice(env.db, env.mem, c.memClient, c.memKey, env.user); return { say: "حذفته ✅" }; } }],
      onText: async (c, text, env) => {
        const n = parseNumber(text);
        if (n == null || n < 0) return null;
        await rememberClient(env.db, env.mem, c.memClient, { prices: { [c.memKey]: n } }, env.user);
        return { say: `صححته إلى ${money(n)} ✅ وبستخدمه المرة الجاية`, next: "mem.client" };
      },
    },
    "mem.svcs": {
      say: "الخدمات اللي أضفتها في الشات. اضغط لحذفها 🗑️",
      options: (c, env) => [
        ...env.mem.services.map((s) => ({ label: `🗑️ ${s.label}`, value: s.key, go: async () => { await forgetService(env.db, env.mem, s.key, env.user); return { again: true, say: `حذفت ${s.label} ✅` }; } })),
        { label: "↩️ رجوع", value: "back", next: "mem.show" },
      ],
    },
    "mem.clear": {
      say: "متأكد؟ بنسى كل الكلمات والأسعار والخدمات اللي تعلمتها 😬",
      options: (c, env) => [
        { label: "نعم، امسح", value: "yes", next: "mem.show", go: async () => { await clearMemory(env.db, env.mem); return { say: "مسحت كل شيء 🧹 بدأنا من جديد" }; } },
        { label: "لا", value: "no", next: "mem.show" },
      ],
    },
  },
};

// ------------------------------------------------------------ step helpers
function paidAnswer(c, env, n) {
  const total = previewTotals(c, env).total;
  if (n < 0) return null;
  if (n > total) return { again: true, say: `المبلغ أكبر من الإجمالي (${money(total)}) 🤔` };
  if (r2(n) === r2(total)) return { ctx: { pay: { full: true } }, say: "يعني دفع كامل ✅", next: "pay.method" };
  return { ctx: { pay: { full: false, paid: r2(n) } }, say: `المستحق ${money(total)} · المدفوع ${money(n)} · المتبقي ${money(total - n)}`, next: "pay.plan" };
}

function editInvoice(inv) {
  const ctx = { ...ctxFromInvoice(inv), doc: "invoice", mode: "edit", target: inv.id, back: "inv.summary", q: "" };
  return { ctx, next: inv.status && inv.status !== "draft" ? "inv.warn" : "inv.fix" };
}

// mark installments paid, oldest first, up to an amount
function payInstallments(inv, amount) {
  let left = Number(amount) || 0;
  const installments = inv.installments.map((x) => {
    if (x.paid || left <= 0) return x;
    if (left >= Number(x.amount)) { left = r2(left - x.amount); return { ...x, paid: true, paidDate: ksaDate(0) }; }
    return x;
  });
  return { ...inv, installments };
}

function foundRows(f = {}) {
  const rows = [];
  if (f.type) rows.push(["النوع", TYPE_LABEL[f.type]]);
  if (f.number) rows.push(["الرقم", f.number]);
  if (f.issueDate) rows.push(["التاريخ", f.issueDate]);
  if (f.buyer?.name) rows.push(["العميل", f.buyer.name]);
  if (f.buyer?.vat) rows.push(["الرقم الضريبي", f.buyer.vat]);
  for (const it of f.items || []) rows.push([`${it.title || "بند"} × ${it.qty || 1}`, money((it.qty || 1) * (it.price || 0))]);
  if (f.discount) rows.push(["الخصم", money(f.discount)]);
  if (f.paid) rows.push(["المدفوع", money(f.paid)]);
  return rows.length ? rows : [["—", "ما لقيت بيانات واضحة"]];
}

async function saveFoundClient(env, buyer) {
  const have = (env.clients || []).find((x) => norm(x.name) === norm(buyer.name));
  const rec = { ...(have || { type: buyer.vat ? "company" : "direct" }) };
  for (const [k, v] of Object.entries(asClient(buyer))) if (v && !rec[k]) rec[k] = v;
  rec.name = have?.name || buyer.name;
  await env.db.put("clients", rec, env.user);
  await env.refresh("clients");
}

// each line's price (before VAT) for this client; unknown titles become
// chat services so they show in the list next time
async function saveFoundPrices(env, f) {
  const basisType = f.exact ? f.type : f.priceBasis === "gross" ? "simplified" : "standard";
  const rate = Number(f.vatRate ?? 15);
  const cat = serviceCatalog(env);
  const prices = {};
  const names = [];
  for (const it of f.items || []) {
    if (!it.title) continue;
    let s = cat.find((x) => norm(x.label) === norm(it.title));
    if (!s) s = await rememberService(env.db, env.mem, it.title, env.user);
    prices[s.key] = toNet(Number(it.price) || 0, basisType, rate);
    names.push(s.label);
  }
  if (f.buyer?.name) await rememberClient(env.db, env.mem, f.buyer.name, { prices, ...(f.type ? { invType: f.type } : {}), ...(f.payMethod ? { payMethod: f.payMethod } : {}) }, env.user);
  return `حفظت ${names.length} خدمات وأسعارها${f.buyer?.name ? ` لـ ${f.buyer.name}` : ""} 🧠`;
}

function ctxFromFound(f, env) {
  const basisType = f.exact ? f.type : f.priceBasis === "gross" ? "simplified" : "standard";
  const items = convertItems((f.items || []).map((it) => ({ ...it, basis: basisType === "simplified" ? "gross" : "net" })), "standard", f.vatRate);
  const cat = serviceCatalog(env);
  const known = (env.clients || []).find((x) => norm(x.name) === norm(f.buyer?.name));
  return {
    client: known ? asClient(known) : asClient(f.buyer || {}),
    clientId: known?.id || null,
    invType: f.type,
    svcs: items.map((it) => {
      const s = cat.find((x) => norm(x.label) === norm(it.title));
      return { key: s?.key || `x:${norm(it.title)}`, label: it.title || "بند", desc: it.desc || "", qty: it.qty || 1, price: it.price };
    }),
    discount: f.discount ? { kind: "amount", value: Number(f.discount) } : { kind: "none" },
    subject: f.subject || "",
    pay: null, issueDate: undefined, supplyDate: undefined, dueDate: undefined,
  };
}

async function saveFoundQuote(env, data) {
  const saved = await env.db.put("quotes", {
    status: "draft", data, client: data.client,
    answers: { preparer: env.user?.name || "", services: [], fromFile: true },
    total: 0,
  }, env.user);
  await env.refresh("quotes");
  return saved.id;
}

// the texts the admin can change (Admin > المحاسب الغبي)
export const FLOW_TEXTS = Object.entries(accountantFlow.steps).filter(([, s]) => s.say).map(([id, s]) => ({ id, say: s.say }));
