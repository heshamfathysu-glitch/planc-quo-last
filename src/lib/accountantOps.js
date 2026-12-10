// «المحاسب الغبي»: turns the chat's answers into the app's own invoice and
// quote records, and records back into answers. The PDFs are drawn by the
// existing generators, so their design does not change.
import { resolveItem, unitPrice, fmt } from "../pdf/engine.js";
import { SERVICES, DEFAULT_TERMS } from "../data/catalog.js";
import { newInvoice, invoiceTotals, paymentSummary, newInstallment, VAT_RATE } from "./invoice.js";
import { addDays, fmtDate, quoteNumber, quoteTotal } from "./compose.js";
import { firstCard, cardItems } from "./quoteOps.js";
import { norm } from "./chatText.js";
import { clientMemory } from "./accountantMemory.js";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const money = (n) => `${fmt(r2(n))} ر.س`;

// ---------------------------------------------------------------- services
// Every service the chat can offer: the price list (prices from tiers), the
// packages, the wizard's services, and the ones added in the chat.
export function serviceCatalog(env) {
  const out = [];
  const pricing = env.pricing;
  for (const [k, s] of Object.entries(pricing?.services || {})) {
    out.push({ key: `p:${k}`, label: s.title || k, ic: "💲" });
  }
  for (const p of env.packages?.packages || []) {
    if (p.title) out.push({ key: `k:${p.id}`, label: p.title, ic: "📦", fixed: true, includes: (p.includes || []).filter(Boolean) });
  }
  for (const s of SERVICES) {
    if (s.id === "custom" || s.id === "package") continue;
    if (out.some((o) => norm(o.label) === norm(s.label))) continue;
    out.push({ key: `s:${s.id}`, label: s.label, ic: s.ic });
  }
  for (const s of env.mem?.services || []) {
    if (!out.some((o) => o.key === s.key)) out.push({ key: s.key, label: s.label, ic: "✳️" });
  }
  return out;
}
export const serviceOf = (env, key) => serviceCatalog(env).find((s) => s.key === key) || null;

// the price list's unit price for a quantity (before VAT), or null
export function listPrice(env, svc) {
  if (!svc) return null;
  if (svc.key.startsWith("p:")) {
    try { return unitPrice(svc.key.slice(2), Number(svc.qty) || 1, env.pricing); } catch { return null; }
  }
  if (svc.key.startsWith("k:")) {
    const p = (env.packages?.packages || []).find((x) => `k:${x.id}` === svc.key);
    return p ? Number(p.price) || 0 : null;
  }
  return null;
}

// the line's description: the price list's own wording, or what was typed
function descOf(env, svc) {
  if (svc.key.startsWith("p:") && env.pricing?.services?.[svc.key.slice(2)]) {
    try { return resolveItem({ service: svc.key.slice(2), qty: Number(svc.qty) || 1, unit_price: Number(svc.price) || 0 }, env.pricing).desc || ""; } catch { /* no tier */ }
  }
  if (svc.includes?.length) return svc.includes.join("، ");
  return svc.desc || "";
}

// ---------------------------------------------------------------- invoices
const rateOf = (ctx) => (ctx.invType === "plain" ? 0 : Number(ctx.vatRate ?? VAT_RATE));
// unit prices in ctx are before VAT; a simplified invoice shows them with VAT
const inBasis = (net, ctx) => (ctx.invType === "simplified" ? r2(net * (1 + rateOf(ctx) / 100)) : r2(net));
export const toNet = (price, type, rate = VAT_RATE) => (type === "simplified" ? r2(price / (1 + rate / 100)) : r2(price));

export function invoiceItems(ctx, env) {
  return (ctx.svcs || []).map((s) => ({
    title: s.label, desc: descOf(env, s), qty: Number(s.qty) || 1, price: inBasis(Number(s.price) || 0, ctx),
  }));
}

function discountAmount(ctx, items) {
  const d = ctx.discount || {};
  if (d.kind === "amount") return r2(d.value);
  if (d.kind === "pct") return r2((items.reduce((s, it) => s + it.qty * it.price, 0) * (Number(d.value) || 0)) / 100);
  return 0;
}

const buyerOf = (c = {}) => ({
  name: c.name || "", vat: c.vat || "", cr: c.cr || "", building: c.building || "",
  street: c.street || "", district: c.district || "", city: c.city || "", postal: c.postal || "",
});

// the invoice the answers describe; base = the invoice being edited
export function buildInvoice(ctx, env, base = null) {
  const items = invoiceItems(ctx, env);
  const fields = {
    type: ctx.invType || "standard",
    subject: ctx.subject ?? "",
    buyer: buyerOf(ctx.client),
    items: items.length ? items : [{ title: "", desc: "", qty: 1, price: 0 }],
    discount: discountAmount(ctx, items),
    vatRate: ctx.invType === "plain" ? 0 : Number(ctx.vatRate ?? VAT_RATE),
    ...(ctx.issueDate ? { issueDate: ctx.issueDate } : {}),
    ...(ctx.supplyDate ? { supplyDate: ctx.supplyDate } : {}),
    ...(ctx.dueDate !== undefined ? { dueDate: ctx.dueDate } : {}),
    ...(ctx.payMethod ? { payMethod: ctx.payMethod } : {}),
    ...(ctx.status ? { status: ctx.status } : {}),
    ...(ctx.clientId ? { clientId: ctx.clientId } : {}),
  };
  if (fields.type === "plain") fields.vatRate = VAT_RATE; // the PDF ignores it for plain
  let inv = base ? { ...base, ...fields } : newInvoice(fields.type, env.invoices || [], env.seller, fields);
  if (fields.type === "simplified" && inv.txn === undefined) inv.txn = "";
  inv = withPayments(inv, ctx);
  return { ...inv, total: invoiceTotals(inv).total };
}

// paid in full, a paid amount, or a paid amount plus a schedule for the rest
function withPayments(inv, ctx) {
  if (!ctx.pay) return inv;
  const total = invoiceTotals(inv).total;
  const p = ctx.pay;
  if (p.full) return { ...inv, paid: total, installments: [] };
  const paid = r2(Math.min(total, Number(p.paid) || 0));
  const n = Math.max(0, Number(p.parts) || 0);
  if (n <= 1) return { ...inv, paid, installments: [], ...(p.due ? { dueDate: p.due } : {}) };
  const left = r2(total - paid);
  const inst = [];
  if (paid > 0) inst.push({ ...newInstallment("الدفعة المقدمة", paid, inv.issueDate), paid: true, paidDate: inv.issueDate });
  const start = p.due || inv.dueDate || addDays(inv.issueDate, 7);
  let rest = left;
  for (let i = 0; i < n; i++) {
    const amount = i === n - 1 ? rest : r2(left / n);
    rest = r2(rest - amount);
    inst.push(newInstallment(`الدفعة ${ORD[inst.length] || inst.length + 1}`, amount, addDays(start, i * (Number(p.every) || 30))));
  }
  return { ...inv, paid: 0, installments: inst, dueDate: start };
}
const ORD = ["الأولى", "الثانية", "الثالثة", "الرابعة", "الخامسة", "السادسة", "السابعة", "الثامنة", "التاسعة", "العاشرة"];

// totals of the invoice the chat would make now
export function previewTotals(ctx, env) {
  const inv = buildInvoice({ ...ctx, pay: null }, env);
  return invoiceTotals(inv);
}

// an invoice back into answers (edit, status, collection)
export function ctxFromInvoice(inv) {
  const rate = Number(inv.vatRate ?? VAT_RATE);
  const type = inv.type || "standard";
  const svcs = (inv.items || []).filter((it) => it.title || Number(it.price)).map((it) => ({
    key: `x:${norm(it.title)}`, label: it.title || "بند", desc: it.desc || "", qty: Number(it.qty) || 1,
    price: toNet(Number(it.price) || 0, type, rate),
  }));
  const ps = paymentSummary(inv);
  return {
    invType: type,
    vatRate: rate,
    client: { ...inv.buyer },
    clientId: inv.clientId,
    svcs,
    discount: Number(inv.discount) ? { kind: "amount", value: Number(inv.discount) } : { kind: "none" },
    issueDate: inv.issueDate, supplyDate: inv.supplyDate, dueDate: inv.dueDate,
    payMethod: inv.payMethod, subject: inv.subject || "", status: inv.status || "draft",
    pay: (inv.installments || []).length ? null : { full: ps.full, paid: ps.paid, parts: 1 },
  };
}

export function invoiceRows(inv) {
  const t = invoiceTotals(inv);
  const ps = paymentSummary(inv, t);
  const rows = [
    ["العميل", inv.buyer?.name || "—"],
    ["النوع", { standard: "فاتورة ضريبية", simplified: "فاتورة ضريبية مبسطة", plain: "فاتورة" }[inv.type] || inv.type],
    ...(inv.items || []).filter((it) => it.title).map((it) => [`${it.title} × ${it.qty}`, money(it.qty * it.price)]),
  ];
  if (t.discount) rows.push(["الخصم", money(t.discount)]);
  if (t.vat) rows.push(["الضريبة", money(t.vat)]);
  rows.push(["الإجمالي", money(t.total)]);
  if (ps.paid) rows.push(["المدفوع", money(ps.paid)], ["المتبقي", money(ps.remaining)]);
  if ((inv.installments || []).length) rows.push(["الدفعات", inv.installments.map((x) => `${money(x.amount)}${x.paid ? " ✓" : x.due ? ` (\u2066${x.due}\u2069)` : ""}`).join(" · ")]);
  rows.push(["الإصدار", inv.issueDate || "—"]);
  if (inv.dueDate) rows.push(["الاستحقاق", inv.dueDate]);
  return rows;
}

// make sure an invoice has a schedule with an unpaid installment of the
// asked amount; returns { inv, index } for the collection invoice
export function ensureInstallment(inv, amount) {
  const t = invoiceTotals(inv);
  const ps = paymentSummary(inv, t);
  const amt = r2(Math.min(Number(amount) || ps.remaining, ps.remaining));
  let inst = (inv.installments || []).map((x) => ({ ...x }));
  if (!inst.length) {
    if (ps.paid > 0) inst.push({ ...newInstallment("الدفعة المقدمة", ps.paid, inv.issueDate), paid: true, paidDate: inv.issueDate });
  } else {
    // take the asked amount out of the unpaid installments, last first
    let cut = amt;
    for (let i = inst.length - 1; i >= 0 && cut > 0; i--) {
      if (inst[i].paid) continue;
      const take = Math.min(cut, Number(inst[i].amount) || 0);
      inst[i].amount = r2(inst[i].amount - take);
      cut = r2(cut - take);
    }
    inst = inst.filter((x) => x.paid || Number(x.amount) > 0);
  }
  const due = addDays(new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10), 7);
  inst.push(newInstallment(`الدفعة ${ORD[inst.length] || inst.length + 1}`, amt, due));
  const rest = r2(t.total - inst.reduce((s, x) => s + (Number(x.amount) || 0), 0));
  if (rest > 0) inst.push(newInstallment(`الدفعة ${ORD[inst.length] || inst.length + 1}`, rest, ""));
  const index = inst.findIndex((x) => !x.paid && r2(x.amount) === amt && x.due === due);
  return { inv: { ...inv, installments: inst, paid: 0 }, index };
}

// ---------------------------------------------------------------- quotes
function quoteItem(env, s) {
  const qty = Number(s.qty) || 1;
  if (s.key.startsWith("p:") && env.pricing?.services?.[s.key.slice(2)]) {
    const list = listPrice(env, s);
    return list != null && r2(list) === r2(s.price) ? { service: s.key.slice(2), qty } : { service: s.key.slice(2), qty, unit_price: Number(s.price) || 0 };
  }
  const desc = descOf(env, s) || (qty > 1 ? `${qty} × ${fmt(r2(s.price))} ريال` : "");
  return { title: s.label, ...(desc ? { desc } : {}), amount: r2(qty * (Number(s.price) || 0)) };
}
function includedLine(env, it) {
  try { it = resolveItem(it, env.pricing || { services: {} }); } catch { /* no tier */ }
  return it.desc ? `${it.title} • ${it.desc}` : it.title || "";
}
function cardDiscount(ctx) {
  const d = ctx.discount || {};
  if (d.kind === "pct" && Number(d.value)) return { discount_pct: Number(d.value) };
  if (d.kind === "amount" && Number(d.value)) return { discount_amount: Number(d.value) };
  return {};
}
const whatOf = (svcs) => {
  const names = [...new Set(svcs.map((s) => s.label))];
  return !names.length ? "خدمات إنتاج المحتوى" : names.length > 3 ? `${names[0]} وخدمات أخرى` : names.join(" و");
};
const validityTerm = (issue, valid) => ({ title: "صلاحية العرض", text: `تاريخ الإصدار: ${fmtDate(issue).replace(/ /g, "")}. العرض صالح حتى ${fmtDate(valid).replace(/ /g, "")}.` });

// a new quote in the fixed template: one option page, then terms and approval
export function buildQuoteData(ctx, env) {
  const issue = ctx.issueDate || new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const valid = addDays(issue, ctx.validDays ?? 7);
  const items = (ctx.svcs || []).map((s) => quoteItem(env, s));
  const what = whatOf(ctx.svcs || []);
  const lines = items.map((it) => includedLine(env, it)).filter(Boolean);
  const disc = cardDiscount(ctx);
  const blocks = [{ type: "intro", text: `يسرنا تقديم عرض سعر لـ${what} بجودة عالية.` }];
  if (lines.length) blocks.push({ type: "box", title: "ماذا يشمل هذا الخيار؟", lines });
  if (disc.discount_pct) blocks.push({ type: "banner", text: `خصم ${fmt(disc.discount_pct)}% على قيمة ${items.length > 1 ? "الخدمات" : "الخدمة"}` });
  blocks.push({ type: "card", brief: true, items, ...disc });
  blocks.push({ type: "dates" });
  const svcs = ctx.svcs || [];
  const title = svcs.length === 1 ? svcs[0].label : svcs.length <= 3 ? svcs.map((s) => s.label).join(" + ") : "باقة الخدمات";
  const terms = ((env.terms || []).filter((t) => t.default !== false).length ? env.terms.filter((t) => t.default !== false) : DEFAULT_TERMS).map((t) => ({ title: t.title, text: t.text }));
  terms.push(validityTerm(issue, valid));
  const code = (env.clients || []).find((c) => norm(c.name) === norm(ctx.client?.name))?.code;
  return {
    client: ctx.client?.name || "العميل",
    subtitle: `عرض ${what}`,
    quote_no: quoteNumber(issue, code),
    issue_date: fmtDate(issue),
    valid_until: fmtDate(valid),
    pages: [
      { eyebrow: "عرض سعر", title, blocks },
      { eyebrow: "تفاصيل التعاون", title: "نطاق التنفيذ والاعتماد", blocks: [{ type: "terms", items: terms }, { type: "approval" }] },
    ],
  };
}

export function newQuoteRecord(ctx, env) {
  const data = buildQuoteData(ctx, env);
  return {
    status: "draft",
    answers: { preparer: env.user?.name || "", issueDate: ctx.issueDate, validDays: ctx.validDays ?? 7, services: [], fromChat: true },
    data,
    client: data.client,
    total: quoteTotal(data, env.pricing || { services: {} }),
    history: [{ status: "draft", at: new Date().toISOString(), by: env.user?.name || "" }],
  };
}

// a saved quote back into answers
export function ctxFromQuote(q, env) {
  const c = firstCard(q.data);
  const items = cardItems(q.data, env.pricing);
  const svcs = items.map((it, i) => {
    const raw = c?.block.items?.[i] || {};
    const qty = Number(raw.qty) || 1;
    const key = raw.service ? `p:${raw.service}` : `x:${norm(it.title)}`;
    return { key, label: it.title || "بند", desc: raw.service ? "" : it.desc || "", qty: raw.service ? qty : 1, price: raw.service ? r2((Number(it.amount) || 0) / qty) : Number(it.amount) || 0 };
  });
  const disc = c?.block.discount_amount ? { kind: "amount", value: Number(c.block.discount_amount) } : c?.block.discount_pct ? { kind: "pct", value: Number(c.block.discount_pct) } : { kind: "none" };
  const known = (env.clients || []).find((x) => norm(x.name) === norm(q.data?.client));
  return { client: known ? { ...known } : { name: q.data?.client || "" }, svcs, discount: disc, validDays: q.answers?.validDays ?? 7, issueDate: q.answers?.issueDate };
}

// the chat's changes into a saved quote: client, the first option's
// services and "what it includes" lines, discount and validity. Other pages
// and anything edited in the editor stay as they are.
export function applyQuoteEdits(q, ctx, env) {
  const data = JSON.parse(JSON.stringify(q.data));
  data.client = ctx.client?.name || data.client;
  const c = firstCard(data);
  if (c) {
    const items = (ctx.svcs || []).map((s) => quoteItem(env, s));
    const page = data.pages[c.pi];
    const { discount_pct: _p, discount_amount: _a, ...rest } = c.block;
    page.blocks[c.bi] = { ...rest, items, ...cardDiscount(ctx) };
    const bx = page.blocks.findIndex((b, i) => i < c.bi && b.type === "box" && !b.bank);
    const lines = items.map((it) => includedLine(env, it)).filter(Boolean);
    if (bx >= 0) page.blocks[bx] = { ...page.blocks[bx], lines };
    const bn = page.blocks.findIndex((b) => b.type === "banner");
    const pct = cardDiscount(ctx).discount_pct;
    if (bn >= 0 && !pct) page.blocks.splice(bn, 1);
    else if (bn >= 0) page.blocks[bn] = { ...page.blocks[bn], text: `خصم ${fmt(pct)}% على قيمة ${items.length > 1 ? "الخدمات" : "الخدمة"}` };
  }
  if (ctx.validDays != null) {
    const issue = q.answers?.issueDate || ctx.issueDate || new Date().toISOString().slice(0, 10);
    const valid = addDays(issue, ctx.validDays);
    data.valid_until = fmtDate(valid);
    for (const p of data.pages) for (const b of p.blocks) {
      if (b.type === "terms") b.items = b.items.map((t) => (t.title === "صلاحية العرض" ? validityTerm(issue, valid) : t));
    }
  }
  return { ...q, data, client: data.client, total: quoteTotal(data, env.pricing || { services: {} }), answers: { ...(q.answers || {}), validDays: ctx.validDays ?? q.answers?.validDays } };
}

export function quoteRows(ctx, env) {
  const data = buildQuoteData(ctx, env);
  const total = quoteTotal(data, env.pricing || { services: {} });
  const rows = [["العميل", ctx.client?.name || "—"]];
  for (const s of ctx.svcs || []) rows.push([`${s.label} × ${s.qty || 1}`, money((Number(s.qty) || 1) * (Number(s.price) || 0))]);
  const d = ctx.discount || {};
  if (d.kind === "pct") rows.push(["الخصم", `${fmt(d.value)}%`]);
  if (d.kind === "amount") rows.push(["الخصم", money(d.value)]);
  rows.push(["الإجمالي شامل الضريبة", money(total)], ["الصلاحية", `${ctx.validDays ?? 7} أيام`]);
  return rows;
}

// ---------------------------------------------------------------- prices
// earlier prices of a service: invoices and quotes whose line has the same
// name. Each { label, price (before VAT), from }
export function earlierPrices(env, svc, kind) {
  const out = [];
  const same = (t) => norm(t) === norm(svc.label) || (norm(t).includes(norm(svc.label)) && norm(svc.label).length >= 4);
  if (kind === "invoice") {
    for (const inv of [...(env.invoices || [])].sort((a, b) => String(b.issueDate).localeCompare(String(a.issueDate)))) {
      for (const it of inv.items || []) {
        if (it.title && same(it.title) && Number(it.price)) {
          out.push({ price: toNet(Number(it.price), inv.type, Number(inv.vatRate ?? VAT_RATE)), from: `${inv.number} · ${inv.buyer?.name || ""}` });
        }
      }
    }
  } else {
    for (const q of [...(env.quotes || [])].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))) {
      if (!q.data) continue;
      const c = firstCard(q.data);
      cardItems(q.data, env.pricing).forEach((it, i) => {
        const qty = Number(c?.block.items?.[i]?.qty) || 1;
        if (it.title && same(it.title) && Number(it.amount)) out.push({ price: r2(it.amount / qty), from: `${q.data.quote_no} · ${q.data.client || ""}` });
      });
    }
  }
  return out.slice(0, 8);
}

export const lastClientPrice = (env, clientName, key) => clientMemory(env.mem, clientName)?.prices?.[key] ?? null;

// a suggested invoice type for a client
export function suggestType(env, client) {
  if (!env.seller?.vat) return "plain";
  const mem = clientMemory(env.mem, client?.name);
  if (mem?.invType) return mem.invType;
  return client?.vat ? "standard" : "standard";
}

// ---------------------------------------------------------------- from quotes
// the same draft invoice the quotes log makes (quoteOps.quoteToInvoice), made
// here without saving so the chat can use its own store
export function invoiceFromQuote(q, env) {
  const c = firstCard(q.data);
  const items = cardItems(q.data, env.pricing).map((it) => ({ title: it.title || "", desc: it.desc || "", qty: 1, price: Number(it.amount) || 0 }));
  const base = items.reduce((s, it) => s + it.price, 0);
  const disc = Number(c?.block.discount_pct) || 0;
  const inv = newInvoice(env.seller?.vat ? "standard" : "plain", env.invoices || [], env.seller, {
    subject: q.data?.subtitle || "",
    buyer: buyerOf({ name: q.data?.client || "" }),
    items: items.length ? items : [{ title: "", desc: "", qty: 1, price: 0 }],
    discount: c?.block.discount_amount ? Number(c.block.discount_amount) : Math.round(base * disc) / 100,
    quoteId: q.id,
    notes: q.data?.quote_no ? `بناء على عرض السعر ${q.data.quote_no}` : "",
  });
  return { ...inv, total: invoiceTotals(inv).total };
}

// a quote from a package, laid out like Admin > الباقات makes it
export function quoteFromPackageData(pkg, client, env, issue) {
  const valid = addDays(issue, 7);
  const terms = ((env.terms || []).filter((t) => t.default !== false).length ? env.terms.filter((t) => t.default !== false) : DEFAULT_TERMS).map((t) => ({ title: t.title, text: t.text }));
  terms.push(validityTerm(issue, valid));
  const includes = (pkg.includes || []).filter(Boolean);
  const code = (env.clients || []).find((c) => norm(c.name) === norm(client))?.code;
  const data = {
    client: client || "عميل غير محدد",
    subtitle: `عرض ${pkg.title}`,
    quote_no: quoteNumber(issue, code),
    issue_date: fmtDate(issue),
    valid_until: fmtDate(valid),
    pages: [
      {
        eyebrow: "عرض سعر",
        title: pkg.title,
        blocks: [
          { type: "intro", text: `يسرنا تقديم عرض سعر لـ${pkg.title} بجودة عالية.` },
          ...(includes.length ? [{ type: "box", title: "ماذا يشمل هذا الخيار؟", lines: includes }] : []),
          { type: "card", brief: true, items: [{ title: pkg.title, amount: Number(pkg.price) || 0 }] },
          { type: "dates" },
        ],
      },
      { eyebrow: "تفاصيل التعاون", title: "نطاق التنفيذ والاعتماد", blocks: [{ type: "terms", items: terms }, { type: "approval" }] },
    ],
  };
  return {
    status: "draft",
    answers: { preparer: env.user?.name || "", issueDate: issue, validDays: 7, services: [], packageId: pkg.id, fromChat: true },
    data,
    client: data.client,
    total: quoteTotal(data, { services: {} }),
    history: [{ status: "draft", at: new Date().toISOString(), by: env.user?.name || "" }],
  };
}

// a copy of a quote for another client, with a new number
export function copyQuoteFor(q, client, env, issue) {
  const { id: _id, createdAt: _c, updatedAt: _u, history: _h, ...rest } = q;
  const code = (env.clients || []).find((c) => norm(c.name) === norm(client))?.code;
  const data = { ...q.data, client, quote_no: quoteNumber(issue, code) };
  return { ...rest, status: "draft", data, client, history: [{ status: "draft", at: new Date().toISOString(), by: env.user?.name || "" }] };
}
