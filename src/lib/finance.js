// Reads the PLAN C accounting workbook (Google Sheet) into plain numbers for
// the finance dashboard. Input: { SHEET: { values: [[...]] } } as sent by
// sheet-sync/Code.gs. Pure functions, no network: tested in test/finance.test.mjs.

const text = (v) => (v === null || v === undefined ? "" : String(v).trim());

// "1,234.50", "(52,386.31)", "-", 1234.5 → number
export function num(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  let s = text(v);
  if (!s || s === "-" || s.startsWith("#")) return 0;
  const neg = /^\(.*\)$/.test(s) || s.startsWith("-");
  s = s.replace(/[(),\s%]|SAR|ر\.س/g, "").replace(/^-/, "");
  const n = parseFloat(s);
  return Number.isFinite(n) ? (neg ? -n : n) : 0;
}
// 0.813 or "81.3%" → 81.3
export function pct(v) {
  if (typeof v === "number") return Math.abs(v) <= 1.5 ? v * 100 : v;
  return num(v);
}

const grid = (book, name) => book?.[name]?.values || [];

// A table whose header row starts with `first` in column `col`. Rows end at the
// first row whose key column is empty, unless `keepGaps` (then empty rows are skipped).
export function table(values, first, { col = 0, keepGaps = false, key } = {}) {
  const h = values.findIndex((r) => text(r[col]) === first);
  if (h < 0) return [];
  const head = values[h].map(text);
  const width = head.findIndex((x, i) => i > col && !x);
  const end = width < 0 ? head.length : width;
  const keyCol = key ? head.indexOf(key) : col;
  const out = [];
  for (let r = h + 1; r < values.length; r++) {
    const row = values[r] || [];
    if (!text(row[keyCol])) { if (keepGaps) continue; break; }
    const o = { _row: r + 1 };
    for (let c = col; c < end; c++) if (head[c]) o[head[c]] = row[c] ?? "";
    out.push(o);
  }
  return out;
}

// the cell under a label anywhere in the sheet (DASHBOARD tiles: label, then value)
export function below(values, label, down = 1) {
  for (let r = 0; r < values.length; r++) {
    const c = (values[r] || []).findIndex((x) => text(x) === label);
    if (c >= 0) return values[r + down]?.[c];
  }
  return undefined;
}

// column `c` label → column `c+1` value (DASHBOARD helpers, SETTINGS)
export function pairs(values, c = 0) {
  const o = {};
  for (const r of values) { const k = text(r?.[c]); if (k && !(k in o)) o[k] = r[c + 1]; }
  return o;
}

// rows under a heading in column `c` until an empty row
function linesAfter(values, heading, c = 1, width = 3) {
  const h = values.findIndex((r) => text(r?.[c]) === heading);
  if (h < 0) return [];
  const out = [];
  for (let r = h + 1; r < values.length; r++) {
    const row = values[r] || [];
    if (!text(row[c])) break;
    out.push(row.slice(c, c + width));
  }
  return out;
}

const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
export const MONTH_OPTIONS = ["All Year", ...MONTHS_EN];
export const monthLabel = (m) => (m === "All Year" ? "السنة كاملة" : MONTHS_AR[MONTHS_EN.indexOf(m)] || m);

// "Nov 2026" or 202611 → "نوفمبر"
function shortMonth(label, key) {
  const k = text(key);
  if (/^\d{6}$/.test(k)) return MONTHS_AR[Number(k.slice(4)) - 1];
  const i = MONTHS_EN.findIndex((m) => text(label).startsWith(m.slice(0, 3)));
  return i >= 0 ? MONTHS_AR[i] : text(label);
}

const STATUS = { OK: "ok", WARNING: "warn", ERROR: "error", CRITICAL: "error" };

export function parseBook(book) {
  const dash = grid(book, "DASHBOARD");
  const help = pairs(dash, 15);
  const settings = pairs(grid(book, "SETTINGS"), 0);

  const monthlyAll = table(grid(book, "MONTHLY SUMMARY"), "Month");
  const monthly = monthlyAll.filter((r) => text(r.Month) !== "YEAR").map((r) => ({
    key: text(r.key), label: shortMonth(r.Month, r.key),
    sales: num(r.Sales), collected: num(r.Collected), direct: num(r["Direct Costs"]),
    gross: num(r["Gross Profit"]), opex: num(r["Operating Expenses"]), net: num(r["Net Profit"]),
    cashIn: num(r["Cash In"]), cashOut: num(r["Cash Out"]), netCash: num(r["Net Cash Flow"]),
    cash: num(r["Closing Cash"]), receivables: num(r["Outstanding Receivables"]),
  }));

  const kpi = {
    sales: num(below(dash, "TOTAL SALES")),
    collected: num(below(dash, "MONEY RECEIVED")),
    receivable: num(below(dash, "CLIENTS STILL OWE US")),
    projectCosts: num(below(dash, "PROJECT COSTS")),
    gross: num(below(dash, "GROSS PROFIT")),
    opex: num(below(dash, "RUNNING COSTS")),
    net: num(below(dash, "NET PROFIT")),
    cash: num(below(dash, "CASH IN HAND")),
  };
  const previous = {
    sales: num(help["Previous sales"]), collected: num(help["Previous collected"]),
    gross: num(help["Previous gross profit"]), net: num(help["Previous net profit"]),
    cash: num(help["Previous closing cash"]), opex: num(help["Previous operating expenses"]),
  };

  const arGrid = grid(book, "ACCOUNTS RECEIVABLE");
  const receivables = table(arGrid, "Client", { keepGaps: false })
    .map((r) => ({
      client: text(r.Client), invoice: text(r.Invoice), date: text(r["Invoice Date"]), due: text(r["Due Date"]),
      amount: num(r["Invoice Amount"]), paid: num(r.Paid), outstanding: num(r.Outstanding),
      days: num(r["Days Outstanding"]), ageing: text(r.Ageing), status: text(r.Status),
    }))
    .filter((r) => r.outstanding > 0.005)
    .sort((a, b) => b.days - a.days || b.outstanding - a.outstanding);
  const ageing = table(arGrid, "AGEING SUMMARY", { col: 12 })
    .filter((r) => text(r["AGEING SUMMARY"]) !== "TOTAL OUTSTANDING")
    .map((r) => ({ bucket: text(r["AGEING SUMMARY"]), amount: num(r.Amount), count: num(r.Invoices) }));

  const payables = table(grid(book, "ACCOUNTS PAYABLE"), "Name")
    .map((r) => ({ name: text(r.Name), project: text(r.Project), date: text(r.Date), due: text(r["Due Date"]), outstanding: num(r.Outstanding), status: text(r.Status), source: text(r.Source) }))
    .filter((r) => r.outstanding > 0.005);

  const projects = table(grid(book, "PROJECT PROFITABILITY"), "Project ID", { keepGaps: true, key: "Project" })
    .map((r) => ({ id: text(r["Project ID"]), name: text(r.Project), client: text(r.Client), sales: num(r.Sales), costs: num(r["Direct Costs"]), gross: num(r["Gross Profit"]), margin: pct(r["Margin %"]), collected: num(r.Collected), outstanding: num(r.Outstanding), status: text(r.Status) }))
    .filter((p) => p.name && (p.sales || p.costs))
    .sort((a, b) => b.gross - a.gross);

  const control = table(grid(book, "CONTROL"), "#")
    .map((r) => ({ n: num(r["#"]), check: text(r.Check), result: text(r.Result), status: STATUS[text(r.Result).toUpperCase()] || "warn", value: num(r.Value), fix: text(r["What to do"]) }));

  const expenseCats = linesAfter(dash, "Top expense categories (sorted)", 18, 2)
    .map(([name, v]) => ({ name: text(name), amount: num(v) }))
    .filter((x) => x.amount > 0);

  const attention = linesAfter(dash, "ATTENTION NEEDED", 1, 3)
    .map(([s, , msg]) => ({ status: STATUS[text(s).toUpperCase()] || "warn", text: text(msg) }));
  const insights = linesAfter(dash, "WHAT THE NUMBERS ARE SAYING", 1, 1).map(([t]) => text(t));

  const vatRows = table(grid(book, "VAT RETURN"), "Month end");
  const vat = vatRows.filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(text(r["Month end"]))).map((r) => ({
    end: text(r["Month end"]), sales: num(r["Sales with VAT (net)"]), output: num(r["Output VAT (charged)"]),
    input: num(r["Input VAT (claimed)"]), net: num(r["Net VAT to pay (+) / reclaim (-)"]),
  }));

  const lists = grid(book, "LISTS");
  const years = lists.slice(3).map((r) => text(r?.[28])).filter((y) => /^\d{4}$/.test(y));

  return {
    period: { year: text(dash[3]?.[2]), month: text(dash[3]?.[4]), label: text(help["Period label"]), years },
    kpi, previous, monthly, receivables, ageing, payables, projects, control, expenseCats, attention, insights, vat,
    help,
    settings: {
      company: text(settings["Company Name"]), today: text(settings.Today),
      vatNumber: text(settings["VAT Registration Number"]), vatFrom: text(settings["VAT Registration Date"]),
      vatRegistered: text(settings["VAT Registered?"]).toUpperCase() === "YES",
    },
    totals: {
      allSales: num(help["Total sales all time"]),
      biggestClient: text(help["Biggest client by sales"]),
      biggestClientSales: num(help["Biggest client sales"]),
      overdue: num(help["Overdue amount"]), overdueCount: num(help["Overdue invoice count"]),
      projects: num(help["Number of projects"]),
    },
  };
}

// ------------------------------------------------------------ analytics
export function delta(now, prev) {
  if (!prev) return null;
  return ((now - prev) / Math.abs(prev)) * 100;
}

// months of cash left at the average monthly cash outflow of the last 3 active months
export function runway(data) {
  const active = data.monthly.filter((m) => m.cashOut > 0).slice(-3);
  const burn = active.length ? active.reduce((s, m) => s + m.cashOut, 0) / active.length : 0;
  const cash = data.kpi.cash;
  return { burn, cash, months: burn > 0 && cash > 0 ? cash / burn : cash <= 0 ? 0 : null };
}

export function concentration(data) {
  const { allSales, biggestClient, biggestClientSales } = data.totals;
  const share = allSales > 0 ? (biggestClientSales / allSales) * 100 : 0;
  return { client: biggestClient, share, risky: share >= 50 };
}

export function health(data) {
  const n = data.control.length;
  const ok = data.control.filter((c) => c.status === "ok").length;
  return { total: n, ok, score: n ? Math.round((ok / n) * 100) : 0, issues: data.control.filter((c) => c.status !== "ok") };
}

// ZATCA quarterly return: due on the last day of the month after the quarter
export function vatDue(data, today = data.settings.today || new Date().toISOString().slice(0, 10)) {
  const [y, m] = today.split("-").map(Number);
  if (!y || !m) return null;
  const qEndMonth = Math.ceil(m / 3) * 3;
  const qStart = `${y}-${String(qEndMonth - 2).padStart(2, "0")}`;
  const qEnd = `${y}-${String(qEndMonth).padStart(2, "0")}`;
  const rows = data.vat.filter((r) => r.end.slice(0, 7) >= qStart && r.end.slice(0, 7) <= qEnd);
  const net = rows.reduce((s, r) => s + r.net, 0);
  const dueY = qEndMonth === 12 ? y + 1 : y;
  const dueM = qEndMonth === 12 ? 1 : qEndMonth + 1;
  const due = new Date(Date.UTC(dueY, dueM, 0)).toISOString().slice(0, 10);
  return { quarter: `${MONTHS_AR[qEndMonth - 3]} - ${MONTHS_AR[qEndMonth - 1]} ${y}`, net, due };
}
