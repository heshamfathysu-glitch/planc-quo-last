// Editing the input sheets of the PLAN C workbook from the site: which columns
// show, which are locked (formulas), drop-down options and field kinds.
// Pure functions over the raw read from sheet-sync/Code.gs.

export const SCRIPT_VERSION = 2; // must match SCRIPT_VERSION in sheet-sync/Code.gs

export const EDIT_SHEETS = [
  { id: "INVOICES", label: "الفواتير", key: "Invoice Number" },
  { id: "PAYMENTS", label: "الدفعات", key: "Payment ID" },
  { id: "EXPENSES", label: "المصروفات", key: "Expense ID" },
  { id: "CLIENTS", label: "العملاء", key: "Client ID" },
  { id: "PROJECTS", label: "المشاريع", key: "Project ID" },
  { id: "FREELANCERS", label: "المستقلون", key: "Freelancer ID" },
  { id: "OWNER MONEY", label: "أموال المالك", key: "Txn ID" },
  { id: "EMPLOYEES", label: "الموظفون", key: "Employee ID" },
  { id: "ADVANCES", label: "السلف", key: "Advance ID" },
  { id: "DRAFT EXPENSES", label: "مصروفات مسودة", key: "Payee" },
];

// Arabic names for the columns people type in
export const COL_AR = {
  "Invoice Number": "رقم الفاتورة", "Invoice Date": "تاريخ الفاتورة", "Due Date": "تاريخ الاستحقاق", Client: "العميل",
  Project: "المشروع", Reference: "المرجع", Description: "الوصف", Sales: "المبيعات (قبل الضريبة)", VAT: "الضريبة", Total: "الإجمالي",
  Paid: "المدفوع", Outstanding: "المتبقي", Status: "الحالة", "Payment ID": "رقم الدفعة", Date: "التاريخ",
  "Payment Method": "طريقة الدفع", Amount: "المبلغ", Notes: "ملاحظات", "Expense ID": "رقم المصروف",
  "Supplier / Freelancer": "المورد / المستقل", "Expense Type": "نوع المصروف", Category: "الفئة", "Paid?": "مدفوع؟",
  "Paid By": "دُفع من", "Document Status": "المستند", "VAT in Amount (from the invoice)": "الضريبة ضمن المبلغ",
  "Useful Life (years) — equipment only": "العمر الإنتاجي (للمعدات)", "Client ID": "رقم العميل", "Client Name": "اسم العميل",
  Company: "الشركة", Phone: "الجوال", Email: "البريد", "Total Sales": "إجمالي المبيعات", "Total Paid": "إجمالي المدفوع",
  Projects: "المشاريع", Overdue: "متأخر", "Days Overdue": "أيام التأخير", "Project ID": "رقم المشروع", "Project Name": "اسم المشروع",
  "Start Date": "البداية", "Delivery Date": "التسليم", "Quoted Amount": "قيمة العرض", "Invoiced Amount": "المفوتر",
  "Collected Amount": "المحصّل", "Direct Costs": "التكاليف المباشرة", "Gross Profit": "إجمالي الربح", "Gross Margin %": "الهامش",
  "Originator (Employee ID)": "صاحب المشروع (الموظف)", "Freelancer ID": "رقم المستقل", Name: "الاسم", Specialty: "التخصص",
  "Cost Date": "تاريخ التكلفة", "Payment Status": "حالة الدفع", "Payment Date": "تاريخ الدفع", "Txn ID": "رقم الحركة",
  Type: "النوع", Person: "الشخص", "Employee ID": "رقم الموظف", Grade: "الدرجة", "Monthly Base Salary": "الراتب الأساسي",
  "Hire Date": "تاريخ التعيين", "Last Working Day": "آخر يوم عمل", "Department / Role": "القسم / الدور",
  "Advance ID": "رقم السلفة", "Advance Date": "تاريخ السلفة", "Advance Amount": "مبلغ السلفة", "Reason / Reference": "السبب / المرجع",
  "Date / Period": "التاريخ / الفترة", Payee: "المستفيد", "Item / Description": "البند", "Amount (SAR)": "المبلغ (ر.س)",
  "In main ledger?": "في الدفتر؟", "Proposed treatment / action": "المعالجة المقترحة", "Source / note": "المصدر",
};
export const colLabel = (h) => COL_AR[h] || h;

// helper columns nobody needs to see
const HIDDEN = new Set(["key", "gm key", "asset seq", "Grade Weight", "Commission Eligible", "Account", "Credit Account", "Debit Account", "Bank/Cash", "Bank/Cash Account", "Credit Account (auto)"]);

const text = (v) => (v === null || v === undefined ? "" : String(v).trim());

export function sheetTable(raw, name) {
  const item = raw?.[name];
  if (!item) return null;
  const head = item.headerRow || 4;
  const values = item.values || [];
  const hdr = (values[head - 1] || []).map(text);
  let width = item.width;
  if (!width) { const seen = new Set(); width = hdr.findIndex((h) => { const bad = !h || seen.has(h); seen.add(h); return bad; }); if (width < 0) width = hdr.length; }
  const headers = hdr.slice(0, width);
  const locked = new Set(item.formulaCols || []);
  const cols = headers.map((h, i) => ({ i, h, label: colLabel(h), locked: locked.has(i), hidden: HIDDEN.has(h), kind: fieldKind(h) }));
  const rows = [];
  for (let r = head; r < values.length; r++) {
    const row = values[r] || [];
    const typed = cols.some((c) => !c.locked && text(row[c.i]));
    if (!typed) continue;
    rows.push({ _row: r + 1, cells: headers.map((_, i) => row[i] ?? "") });
  }
  return { name, cols, rows };
}

export function fieldKind(h) {
  if (/date|day/i.test(h) && !/period/i.test(h)) return "date";
  if (/^(amount|sales|quoted amount|monthly base salary|advance amount|amount \(sar\)|vat in amount)/i.test(h) || /useful life/i.test(h)) return "number";
  if (/email/i.test(h)) return "email";
  if (/phone/i.test(h)) return "tel";
  if (/notes|description|treatment|reason/i.test(h)) return "long";
  return "text";
}

// LISTS: a header in row 3, options below it until a blank cell
export function lists(raw) {
  const v = raw?.LISTS?.values || [];
  const head = (v[2] || []).map(text);
  const out = {};
  head.forEach((h, c) => {
    if (!h || out[h]) return;
    const opts = [];
    for (let r = 3; r < v.length; r++) { const x = text(v[r]?.[c]); if (!x) break; opts.push(x); }
    out[h] = opts;
  });
  return out;
}

const column = (raw, sheet, header) => {
  const t = sheetTable(raw, sheet);
  if (!t) return [];
  const c = t.cols.find((x) => x.h === header);
  return c ? [...new Set(t.rows.map((r) => text(r.cells[c.i])).filter(Boolean))] : [];
};

// the drop-down for a column, as the sheet's own data validation has it
export function optionsFor(raw, sheet, header, L = lists(raw)) {
  switch (header) {
    case "Client": return column(raw, "CLIENTS", "Client Name");
    case "Project": return column(raw, "PROJECTS", "Project Name");
    case "Invoice Number": return sheet === "PAYMENTS" ? column(raw, "INVOICES", "Invoice Number") : null;
    case "Payment Method": return L["PAYMENT METHOD"] || null;
    case "Expense Type": return L["EXPENSE TYPE"] || null;
    case "Category": return L.CATEGORY || null;
    case "Specialty": return L.SPECIALTY || null;
    case "Paid?": return L["YES / NO"] || ["YES", "NO"];
    case "Payment Status": return L["PAID?"] || ["Paid", "Unpaid"];
    case "Paid By": return L["PAID BY"] || null;
    case "Document Status": return L["DOCUMENT STATUS"] || null;
    case "Type": return sheet === "OWNER MONEY" ? L["OWNER MONEY TYPE"] || null : null;
    case "Status":
      if (sheet === "CLIENTS") return L["CLIENT STATUS"] || null;
      if (sheet === "PROJECTS") return L["PROJECT STATUS"] || null;
      if (sheet === "EMPLOYEES") return ["Active", "Inactive"];
      return null;
    case "Employee ID": return sheet === "ADVANCES" ? column(raw, "EMPLOYEES", "Employee ID") : null;
    case "Originator (Employee ID)": return column(raw, "EMPLOYEES", "Employee ID");
    case "Freelancer ID": return sheet === "FREELANCERS" ? sideList(raw) : null;
    default: return null;
  }
}

// FREELANCERS keeps its people list to the right of the costs table
function sideList(raw) {
  const v = raw?.FREELANCERS?.values || [];
  const hdr = (v[3] || []).map(text);
  const c = hdr.indexOf("Freelancer ID", 1);
  if (c < 0) return null;
  const out = [];
  for (let r = 4; r < v.length; r++) { const x = text(v[r]?.[c]); if (x) out.push(x); }
  return out;
}

// next id in the same style: INV-2026-005 → INV-2026-006, PAY-005 → PAY-006
export function nextId(ids) {
  const parsed = ids.map(text).map((id) => /^(.*?)(\d+)$/.exec(id)).filter(Boolean);
  if (!parsed.length) return "";
  const prefix = parsed[parsed.length - 1][1]; // the style of the newest row
  const same = parsed.filter((m) => m[1] === prefix);
  const n = Math.max(...same.map((m) => Number(m[2])));
  const width = Math.max(...same.map((m) => m[2].length));
  return prefix + String(n + 1).padStart(width, "0");
}

// a typed value back to what the sheet expects
export function toCell(kind, v) {
  if (v === "" || v === null || v === undefined) return "";
  if (kind === "number") { const n = Number(String(v).replace(/,/g, "")); return Number.isFinite(n) ? n : v; }
  return String(v);
}
