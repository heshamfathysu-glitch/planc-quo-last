// What goes into each accounts report, once for the PDF (report.js spec) and
// once for Excel (xlsx.js sheet), so the two always match.
import { ksaToday } from "./accounts.js";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const periodText = (from, to) => from && to ? `من ${from} إلى ${to}` : from ? `من ${from}` : to ? `حتى ${to}` : "كل الفترات";
const safe = (s) => String(s || "").replace(/[\\/:*?"<>|]+/g, "-").trim();
const stamp = () => ksaToday().replace(/-/g, "");

// ---- statement of account for one party
export function statementReport(type, name, st, from, to) {
  const client = type === "client";
  const cols = [
    { label: "التاريخ", w: 64 }, { label: "المرجع", w: 92 }, { label: "البيان", w: 155 },
    { label: "مدين", w: 68, num: true }, { label: "دائن", w: 68, num: true }, { label: "الرصيد", w: 72, num: true },
  ];
  const rows = [];
  if (from) rows.push({ cells: [from, "", "رصيد سابق", null, null, st.opening], bold: true });
  for (const l of st.rows) rows.push([l.date, l.ref || "", l.desc, l.debit || null, l.credit || null, l.balance]);
  const label = client ? (st.closing >= 0 ? "المستحق على العميل" : "رصيد لصالح العميل") : (st.closing >= 0 ? "المستحق للمورد" : "رصيد على المورد");
  const pdf = {
    title: "كشف حساب",
    subtitle: name,
    docNo: `STATEMENT ${ksaToday()}`,
    meta: [["الطرف", client ? "عميل" : "مورد"], ["من", from || "بداية التعامل"], ["إلى", to || ksaToday()], ["تاريخ الكشف", ksaToday()]],
    summary: [["رصيد أول الفترة", st.opening], ["مدين", st.debit], ["دائن", st.credit], [label, Math.abs(st.closing), true]],
    columns: cols,
    rows,
    total: ["", "", "الإجمالي", st.debit, st.credit, st.closing],
    note: client
      ? "مدين: فواتير العميل. دائن: ما دفعه العميل. الرصيد الموجب مبلغ مستحق على العميل. جميع المبالغ بالريال السعودي."
      : "دائن: فواتير المورد. مدين: ما دفعناه له. الرصيد الموجب مبلغ مستحق للمورد. جميع المبالغ بالريال السعودي.",
  };
  const sheet = {
    name: "كشف حساب",
    cols: [12, 18, 40, 14, 14, 14],
    rows: [
      cols.map((c) => c.label),
      ...rows.map((r) => (Array.isArray(r) ? r : r.cells).map((v) => v ?? "")),
      ["", "", { v: "الإجمالي", bold: true }, { v: st.debit, bold: true }, { v: st.credit, bold: true }, { v: st.closing, bold: true }],
    ],
  };
  return { pdf, sheet, file: `كشف حساب - ${safe(name)} - ${stamp()}` };
}

// ---- debtors or creditors list
export function balancesReport(type, list) {
  const client = type === "client";
  const rows = list.filter((r) => r.balance !== 0);
  const cols = [
    { label: client ? "العميل" : "المورد", w: 150 }, { label: "الرصيد", w: 74, num: true }, { label: "لم يحن", w: 62, num: true },
    { label: "متأخر حتى 30", w: 62, num: true }, { label: "31 - 90 يوما", w: 62, num: true }, { label: "أكثر من 90", w: 62, num: true }, { label: "أقدم استحقاق", w: 66 },
  ];
  const cells = (r) => [r.name, r.balance, r.current || null, r.d30 || null, r2(r.d60 + r.d90) || null, r.older || null, r.oldest || "—"];
  const sum = (k) => r2(rows.reduce((t, r) => t + (r[k] || 0), 0));
  const total = r2(rows.reduce((t, r) => t + Math.max(0, r.balance), 0));
  const late = r2(rows.reduce((t, r) => t + r.overdue, 0));
  const title = client ? "تقرير المدينين" : "تقرير الدائنين";
  const pdf = {
    title,
    subtitle: client ? "المبالغ المستحقة على العملاء" : "المبالغ المستحقة للموردين",
    docNo: `${client ? "DEBTORS" : "CREDITORS"} ${ksaToday()}`,
    meta: [["تاريخ التقرير", ksaToday()], ["عدد الأطراف", String(rows.length)], ["العملة", "ريال سعودي"]],
    summary: [[client ? "إجمالي المستحق لنا" : "إجمالي المستحق علينا", total, true], ["منها متأخر", late]],
    columns: cols,
    rows: rows.map(cells),
    total: ["الإجمالي", sum("balance"), sum("current"), sum("d30"), r2(sum("d60") + sum("d90")), sum("older"), ""],
    note: "التأخير محسوب من تاريخ الاستحقاق، والمدفوعات تُخصم من أقدم المستحقات أولا.",
  };
  const sheet = {
    name: client ? "المدينون" : "الدائنون",
    cols: [32, 14, 14, 14, 14, 14, 14],
    rows: [cols.map((c) => c.label), ...rows.map((r) => cells(r).map((v) => v ?? "")), ["الإجمالي", sum("balance"), sum("current"), sum("d30"), r2(sum("d60") + sum("d90")), sum("older"), ""].map((v) => ({ v, bold: true }))],
  };
  return { pdf, sheet, file: `${title} - ${stamp()}` };
}

// ---- the register for a period
export function registerReport(rows, from, to) {
  const cols = [
    { label: "التاريخ", w: 62 }, { label: "الرقم", w: 92 }, { label: "النوع", w: 58 }, { label: "الطرف", w: 120 },
    { label: "البيان", w: 110 }, { label: "المبلغ", w: 70, num: true }, { label: "المتبقي", w: 64, num: true },
  ];
  const cells = (r) => [r.date, r.ref ? `${r.number} / ${r.ref}` : r.number, r.kindLabel, r.party || "—", [r.category, r.desc].filter(Boolean).join(" · ") || r.status || "", r.amount, r.remaining || null];
  const by = (k) => r2(rows.filter((r) => r.kind === k).reduce((t, r) => t + r.amount, 0));
  const pdf = {
    title: "سجل الحسابات",
    subtitle: from || to ? "حركات الفترة المختارة" : "كل الحركات",
    docNo: `REGISTER ${ksaToday()}`,
    meta: [["من", from || "البداية"], ["إلى", to || ksaToday()], ["عدد الحركات", String(rows.length)], ["تاريخ التقرير", ksaToday()]],
    summary: [["المبيعات", by("sale")], ["المشتريات والمصروفات", by("bill")], ["المقبوضات", by("receipt")], ["المدفوعات", by("payment")]],
    columns: cols,
    rows: rows.map(cells),
    total: null,
    note: "المبيعات تشمل الفواتير الصادرة والمدفوعة فقط، دون المسودات.",
  };
  const sheet = {
    name: "السجل",
    cols: [12, 24, 12, 28, 36, 14, 14, 14, 12],
    rows: [
      [...cols.map((c) => c.label), "الضريبة", "الحالة"],
      ...rows.map((r) => [...cells(r).map((v) => v ?? ""), r.vat || "", r.status || ""]),
    ],
  };
  return { pdf, sheet, file: `سجل الحسابات - ${stamp()}` };
}

// ---- VAT guide and expenses by category, Excel only (also shown on screen)
export function vatSheet(v, cats, from, to) {
  return {
    name: "الضريبة والمصروفات",
    cols: [36, 16],
    rows: [
      ["البند", "المبلغ"],
      ["الفترة", periodText(from, to)],
      ["المبيعات الخاضعة للضريبة", v.sales],
      ["ضريبة المبيعات (مخرجات)", v.salesVat],
      ["المشتريات قبل الضريبة", v.buys],
      ["ضريبة المشتريات (مدخلات)", v.buysVat],
      [{ v: "صافي الضريبة المستحقة", bold: true }, { v: v.net, bold: true }],
      ["", ""],
      [{ v: "المصروفات حسب التصنيف", bold: true }, ""],
      ...cats.map((c) => [c.category, c.amount]),
    ],
  };
}
