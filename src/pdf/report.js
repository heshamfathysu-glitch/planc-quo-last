// PLAN C report PDF (statement of account, debtors, creditors, register) in
// the quote's fixed frame, like the invoices: navy bar, logo, header and
// footer rules, IBM Plex Sans Arabic, theme colours. The body is a row of
// detail cells, optional summary boxes and one table that runs over pages.
//
// spec: {
//   title, subtitle, docNo,                 header and footer
//   meta: [[label, value]],                 up to 4 cells under the header
//   summary: [[label, amount, strong?]],    up to 4 boxes (amount in SAR)
//   columns: [{ label, w, num? }],          right to left; widths add up to 519
//   rows: [[cell...]], bold rows: { cells, bold: true }
//   total: [cell...] or null                last row on a tinted band
//   note: text under the table
// }
import { Quote, ML, MR, HEADER_LINE, FOOTER_LINE, CONTENT_LIMIT } from "./engine.js";
import { money2 } from "../lib/invoice.js";

const CW = MR - ML;
const ROW = 24, HEAD = 30;

class Report extends Quote {
  constructor(spec, assets, theme) {
    super({ client: "" }, assets, { services: {} }, theme);
    this.s = spec;
    this.c.setDocumentProperties({ title: [spec.title, spec.subtitle].filter(Boolean).join(" - "), author: "PLAN C" });
    // scale the columns to the content width
    const sum = spec.columns.reduce((t, c) => t + c.w, 0) || 1;
    this.cols = spec.columns.map((c) => ({ ...c, w: (c.w * CW) / sum }));
  }

  frame(n, total) {
    const c = this.c, t = this.t, s = this.s;
    this.rect(0, 0, c.internal.pageSize.getWidth(), 8, t.bar, false);
    if (this.logo) c.addImage(this.logo, "PNG", ML, 28.34, 140, 65.325138, "logo", "FAST");
    this.fitText(MR, 53.05, s.title, 21, t.ink, MR - 198, this.emph());
    this.fitText(MR, 83.7, s.subtitle || "", 14, t.muted, MR - 198);
    this.rule(HEADER_LINE, ML, MR, 0.7);
    this.rule(FOOTER_LINE, ML, MR, 0.7);
    c.setFont("helvetica", "normal");
    c.setFontSize(8);
    c.setTextColor(...t.footer);
    const right = `${s.docNo || ""} | ${n} / ${total}`;
    c.text("PLAN C / CREATIVE SOLUTIONS", ML, 824, { baseline: "alphabetic" });
    c.text(right, MR - c.getTextWidth(right), 824, { baseline: "alphabetic" });
  }

  // a line of text that shrinks to fit, aligned right, left or centre
  fit(x, base, text, size, color, maxW, align = "right", weight) {
    const w = this.width(text, size, weight);
    this.text(x, base, text, w > maxW ? (size * maxW) / w : size, color, align, weight);
  }

  meta(top) {
    const cells = (this.s.meta || []).slice(0, 4);
    if (!cells.length) return top;
    const t = this.t, w = CW / 4;
    cells.forEach(([label, value], i) => {
      const x = MR - i * w;
      this.text(x, top + 14, label, 10, t.muted);
      this.fit(x, top + 33, value || "—", 13, t.ink, w - 10);
    });
    this.rule(top + 47, ML, MR, 0.5);
    return top + 47;
  }

  summary(top) {
    const boxes = (this.s.summary || []).slice(0, 4);
    if (!boxes.length) return top;
    const t = this.t, gap = 10, w = (CW - gap * (boxes.length - 1)) / boxes.length, h = 58;
    boxes.forEach(([label, amount, strong], i) => {
      const right = MR - i * (w + gap);
      this.rect(right - w, top, w, h, strong ? t.totalBg : t.box, !strong);
      this.fit(right - 12, top + 21, label, 10.5, t.muted, w - 24);
      this.fit(right - 12, top + 44, `${money2(amount)} SAR`, 15, strong ? t.accent : t.ink, w - 24, "right", this.emph());
    });
    return top + h;
  }

  tableHead(top) {
    const t = this.t;
    this.rect(ML, top, CW, HEAD, t.box2, false);
    let right = MR;
    for (const col of this.cols) {
      if (col.num) this.fit(right - col.w / 2, top + 19, col.label, 9.5, t.ink, col.w - 6, "center");
      else this.fit(right - 8, top + 19, col.label, 9.5, t.ink, col.w - 12);
      right -= col.w;
    }
    return top + HEAD;
  }

  row(top, r, band) {
    const t = this.t, cells = Array.isArray(r) ? r : r.cells, bold = !Array.isArray(r) && r.bold;
    if (band) this.rect(ML, top, CW, ROW, t.totalBg, false);
    let right = MR;
    this.cols.forEach((col, i) => {
      const v = cells[i];
      if (v !== null && v !== undefined && v !== "") {
        const text = col.num && typeof v === "number" ? money2(v) : String(v);
        const weight = bold || band ? this.emph() : undefined;
        const color = band && col.num ? t.accent : t.ink;
        if (col.num) this.fit(right - col.w / 2, top + 16, text, 10, color, col.w - 6, "center", weight);
        else this.fit(right - 8, top + 16, text, 10, color, col.w - 12, "right", weight);
      }
      right -= col.w;
    });
    if (!band) this.rule(top + ROW, ML, MR, 0.4);
    return top + ROW;
  }

  noteHeight() {
    return this.s.note ? 16 + this.wrap(this.s.note, 9.5, CW).length * 14 : 0;
  }
  note(top) {
    if (!this.s.note) return;
    this.wrap(this.s.note, 9.5, CW).forEach((l, i) => this.text(MR, top + 18 + i * 14, l, 9.5, this.t.muted));
  }

  build() {
    const rows = this.s.rows || [];
    // plan the pages: how many rows fit on each
    this.dry = true;
    const first = this.summary(this.meta(HEADER_LINE + 12) + 16) + 18;
    this.dry = false;
    const pages = [];
    let y = first + HEAD, page = [];
    rows.forEach((r, i) => {
      if (y + ROW > CONTENT_LIMIT) { pages.push(page); page = []; y = HEADER_LINE + 22 + HEAD; }
      page.push(i);
      y += ROW;
    });
    const tail = (this.s.total ? ROW + 6 : 0) + (this.s.note ? 8 + this.noteHeight() : 0);
    pages.push(page);
    const tailOnNext = y + tail > CONTENT_LIMIT;
    if (tailOnNext) pages.push([]);

    pages.forEach((idx, p) => {
      if (p) this.c.addPage();
      this.frame(p + 1, pages.length);
      let yy;
      if (p === 0) yy = this.tableHead(this.summary(this.meta(HEADER_LINE + 12) + 16) + 18);
      else yy = this.tableHead(HEADER_LINE + 22);
      if (!rows.length && p === 0) {
        this.text(MR - 8, yy + 20, "لا توجد حركات في هذه الفترة", 10.5, this.t.muted);
        yy += ROW;
      }
      for (const i of idx) yy = this.row(yy, rows[i]);
      if (p === pages.length - 1) {
        if (this.s.total) yy = this.row(yy + 6, this.s.total, true);
        this.note(yy + 8);
      }
    });
    return this.c;
  }
}

export function buildReport(spec, assets, theme) {
  return new Report(spec, assets, theme).build();
}
