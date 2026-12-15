// Made-up numbers in the same layout as the PLAN C accounting workbook.
// Used by the "demo" link (local QA and screenshots) and by the tests.
// No real client or company figures belong in this file: the repo is public.

const blank = (n) => Array(n).fill("");
const row = (cells, at = 0, width = 26) => { const r = blank(width); cells.forEach((v, i) => { r[at + i] = v; }); return r; };

function dashboard(period = { year: 2026, month: "All Year" }) {
  const v = [];
  v[0] = row(["A1"]);
  v[1] = row(["Everything here is calculated from your own entries."]);
  v[2] = row([]);
  v[3] = row(["", "PERIOD", period.year, "Month", period.month, "Full year 2026"]);
  v[4] = row([]);
  v[5] = row(["", "THE MONEY  ·  selected period"]);
  v[6] = row(["", "TOTAL SALES", "", "", "MONEY RECEIVED", "", "", "CLIENTS STILL OWE US", "", "", "PROJECT COSTS"]);
  v[7] = row(["", 48200, "", "", 39650, "", "", 12300, "", "", 9100]);
  v[8] = row(["", "Previous: 41,000", "", "", "Previous: 35,500", "", "", "Overdue: 7,800 SAR across 2 invoice(s)"]);
  v[9] = row([]);
  v[10] = row(["", "GROSS PROFIT", "", "", "RUNNING COSTS", "", "", "NET PROFIT", "", "", "CASH IN HAND"]);
  v[11] = row(["", 39100, "", "", 31800, "", "", 7300, "", "", 18450]);
  for (let i = 12; i < 60; i++) v[i] = row([]);
  // helpers (P:Q)
  const help = [
    ["Month number (0 = all year)", 0], ["Period from", 202601], ["Period to", 202612], ["Year to date from", 202601],
    ["Previous period from", 202501], ["Previous period to", 202512], ["Period label", "Full year 2026"], [],
    ["Previous sales", 41000], ["Previous collected", 35500], ["Previous direct costs", 7600], ["Previous operating expenses", 28800],
    ["Previous gross profit", 33400], ["Previous net profit", 4600], ["Previous closing cash", 12900], ["Overdue amount", 7800],
    ["Overdue invoice count", 2], ["Freelancer cost this period", 6400], ["Worst project margin", 0.42], ["Worst margin project", "مشروع تجريبي ج"],
    ["Biggest client balance", 5200], ["Biggest client name", "عميل تجريبي أ"], ["Lowest monthly cash", 2100], ["Projects losing money", 0],
    ["Projects under 30% margin", 0], ["Unpaid freelancer costs", 1500], ["Accounting problems", 2], ["Invoices missing client or project", 0],
    ["Total sales all time", 48200], ["Biggest client by sales", "عميل تجريبي أ"], ["Biggest client sales", 26500], ["Number of projects", 5],
    ["Best project", "مشروع تجريبي أ"], ["Best project profit", 15400],
  ];
  help.forEach(([k, val], i) => { if (k) { v[1 + i][15] = k; v[1 + i][16] = val; } });
  v[17][18] = "Top expense categories (sorted)";
  [["Salaries & Wages", 14000], ["Office", 6200], ["Housing", 4800], ["Car", 3600], ["Software & Subscriptions", 2100], ["Marketing", 1100]]
    .forEach(([k, a], i) => { v[18 + i][18] = k; v[18 + i][19] = a; });
  v[30][1] = "ATTENTION NEEDED";
  [["WARNING", "SAR 7,800 is overdue from 2 invoice(s)."], ["CRITICAL", "2 accounting check(s) are failing. Open the CONTROL sheet."], ["OK", "No project is losing money."]]
    .forEach(([s, t], i) => { v[31 + i][1] = s; v[31 + i][3] = t; });
  v[36][1] = "WHAT THE NUMBERS ARE SAYING";
  ["Sales of SAR 48,200 this period, up 18% on the previous period.", "Gross margin is 81% this period.", "SAR 12,300 is currently outstanding from clients and 2 invoice(s) are overdue."]
    .forEach((t, i) => { v[37 + i][1] = t; });
  return v;
}

const monthly = () => {
  const head = ["Month", "Sales", "Collected", "Direct Costs", "Gross Profit", "Operating Expenses", "Net Profit", "Cash In", "Cash Out", "Net Cash Flow", "Closing Cash", "Outstanding Receivables", "key"];
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const sales = [0, 0, 0, 0, 0, 0, 2400, 5200, 6100, 9800, 14200, 10500];
  let cash = 0;
  const rows = names.map((n, i) => {
    const s = sales[i], col = Math.round(s * 0.82), dc = Math.round(s * 0.19), op = i >= 6 ? 4200 + i * 120 : 0;
    const out = dc + op; cash += col - out;
    return [`${n} 2026`, s, col, dc, s - dc, op, s - dc - op, col, out, col - out, cash, Math.round(s * 0.18), `2026${String(i + 1).padStart(2, "0")}`];
  });
  return [["MONTHLY SUMMARY"], ["One row per month."], [], head, ...rows, ["YEAR", 48200, 39650]];
};

const receivable = () => [
  ["ACCOUNTS RECEIVABLE"], ["Built automatically."], [],
  ["Client", "Invoice", "Invoice Date", "Due Date", "Invoice Amount", "Paid", "Outstanding", "Days Outstanding", "Ageing", "Status", "Client ID", "", "AGEING SUMMARY", "Amount", "Invoices"],
  ["عميل تجريبي أ", "INV-2026-101", "2026-10-20", "2026-11-19", 12000, 6800, 5200, 26, "1-30", "Overdue", "CL-101", "", "Current", 4500, 1],
  ["عميل تجريبي ب", "INV-2026-102", "2026-09-28", "2026-10-28", 2600, 0, 2600, 48, "31-60", "Overdue", "CL-102", "", "1-30", 5200, 1],
  ["عميل تجريبي ج", "INV-2026-103", "2026-12-01", "2026-12-31", 4500, 0, 4500, 0, "Current", "Unpaid", "CL-103", "", "31-60", 2600, 1],
  ["عميل تجريبي د", "INV-2026-104", "2026-11-02", "2026-12-02", 3000, 3000, 0, 0, "Settled", "Paid", "CL-104", "", "61-90", 0, 0],
  ["", "", "", "", "", "", "", "", "", "", "", "", "90+", 0, 0],
  ["", "", "", "", "", "", "", "", "", "", "", "", "TOTAL OUTSTANDING", 12300, 3],
];

const payable = () => [
  ["ACCOUNTS PAYABLE"], [""], [],
  ["Name", "Project", "Date", "Reference", "Amount", "Paid", "Outstanding", "Due Date", "Status", "Source"],
  ["مصور مستقل تجريبي", "مشروع تجريبي ب", "2026-12-05", "FRL-01", 1500, 0, 1500, "2026-12-20", "Unpaid", "Freelancer"],
  ["مورد تجريبي", "", "2026-11-01", "EXP-09", 900, 900, 0, "2026-12-01", "Settled", "Expense"],
];

const projects = () => [
  ["PROJECT PROFITABILITY"], [""], [],
  ["Project ID", "Project", "Client", "Sales", "Direct Costs", "Gross Profit", "Margin %", "Collected", "Outstanding", "Status", "Rank"],
  ["", "", "", "", "", "", "", "", "", "", "#N/A"],
  ["PRJ-101", "مشروع تجريبي أ", "عميل تجريبي أ", 18000, 2600, 15400, 0.856, 12800, 5200, "Completed", 1],
  ["PRJ-102", "مشروع تجريبي ب", "عميل تجريبي ب", 12500, 3100, 9400, 0.752, 9900, 2600, "Active", 2],
  ["PRJ-103", "مشروع تجريبي ج", "عميل تجريبي ج", 9200, 2400, 6800, 0.739, 4700, 4500, "Active", 3],
  ["PRJ-104", "مشروع تجريبي د", "عميل تجريبي د", 5500, 1000, 4500, 0.818, 5500, 0, "Completed", 4],
  ["PRJ-105", "مشروع تجريبي هـ", "عميل تجريبي أ", 3000, 1740, 1260, 0.42, 3000, 0, "Active", 5],
];

const control = () => {
  const checks = [
    "General Journal balanced?", "Ledger debits equal ledger credits?", "Trial Balance balanced?", "Balance Sheet balanced?  (Assets = Liabilities + Equity)",
    "Cash Flow matches the ledger?", "Invoices with no client?", "Receivables list matches the ledger?", "Negative cash in any month?",
    "Overdue invoices (amount)", "Expenses with no proper source document?", "Every expense says who paid it (Paid By)?", "Commission paid out equals commission earned (within rounding)?",
  ];
  const res = ["OK", "OK", "OK", "OK", "OK", "OK", "ERROR", "OK", "WARNING", "WARNING", "OK", "ERROR"];
  const val = [0, 0, 0, 0, 0, 0, 1200, 0, 7800, 6, 0, 340];
  return [["CONTROL"], [""], [""], ["#", "Check", "Result", "Value", "What to do"],
    ...checks.map((c, i) => [i + 1, c, res[i], val[i], res[i] === "OK" ? "—" : "Open the matching sheet and fix the row."])];
};

const vat = () => [
  ["VAT RETURN"], [""], ["VAT number:", "300000000000003", "Registered from:", "2026-10-19"],
  ["Month end", "Sales with VAT (net)", "Output VAT (charged)", "Purchases with VAT (net)", "Input VAT (claimed)", "Net VAT to pay (+) / reclaim (-)"],
  ["2026-10-31", 9800, 1470, 600, 90, 1380], ["2026-11-30", 14200, 2130, 0, 0, 2130], ["2026-12-31", 10500, 1575, 400, 60, 1515],
  ["TOTAL", 34500, 5175, 1000, 150, 5025],
];

const settings = () => [
  ["SETTINGS  ·  PLAN C"], [""], [], ["Company Name", "PLAN C"], ["Currency", "SAR"], ["VAT Registered?", "YES"],
  ["Today", "2026-12-15"], ["VAT Registration Date", "2026-10-19"], ["VAT Registration Number", "300000000000003"],
];

export function demoBook(period) {
  return {
    DASHBOARD: { values: dashboard(period) },
    "MONTHLY SUMMARY": { values: monthly() },
    "ACCOUNTS RECEIVABLE": { values: receivable() },
    "ACCOUNTS PAYABLE": { values: payable() },
    "PROJECT PROFITABILITY": { values: projects() },
    CONTROL: { values: control() },
    "VAT RETURN": { values: vat() },
    SETTINGS: { values: settings() },
  };
}

export const demoChanges = [
  { id: 1, at: "2026-12-15T08:10:00.000Z", by: "", sheet: "PAYMENTS", cell: "H9", old: "", val: 2500, source: "sheet" },
  { id: 2, at: "2026-12-15T09:40:00.000Z", by: "", sheet: "INVOICES", cell: "A10", old: "", val: "INV-2026-105", source: "sheet" },
];
