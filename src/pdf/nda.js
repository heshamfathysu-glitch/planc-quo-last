// PLAN C non-disclosure agreement PDF, in the quote's fixed frame (navy bar,
// logo, header and footer rules, IBM Plex Sans Arabic, theme colours), like
// the invoices. Body: agreement details, the two parties, the preamble, the
// numbered clauses and the two signature boxes.
import { Quote, ML, MR, HEADER_LINE, FOOTER_LINE, CONTENT_LIMIT } from "./engine.js";
import { clauseLabel, fillClause, preamble, yearsText, clientIdRows, isPerson } from "../lib/nda.js";

const CW = MR - ML;
const GAP = 12;
const BODY = 10.5, LEAD = 17.5; // clause text
const HEAD = 12.5;
const SIG_H = 176;

class Nda extends Quote {
  constructor(nda, assets, theme) {
    super({ client: nda.client?.name || "" }, assets, { services: {} }, theme);
    this.n = nda;
    this.c.setDocumentProperties({ title: `اتفاقية عدم إفصاح ${nda.number || ""}`, author: "PLAN C" });
  }

  frame(n, total) {
    const c = this.c, t = this.t, d = this.n;
    this.rect(0, 0, c.internal.pageSize.getWidth(), 8, t.bar, false);
    if (this.logo) c.addImage(this.logo, "PNG", ML, 28.34, 140, 65.325138, "logo", "FAST");
    this.fitText(MR, 53.05, "اتفاقية عدم إفصاح", 21, t.ink, MR - 198, this.emph());
    this.fitText(MR, 83.7, d.client?.name ? `بين ${d.planc?.name || "PLAN C"} و${d.client.name}` : "اتفاقية سرية بين طرفين", 14, t.muted, MR - 198);
    this.rule(HEADER_LINE, ML, MR, 0.7);
    this.rule(FOOTER_LINE, ML, MR, 0.7);
    c.setFont("helvetica", "normal");
    c.setFontSize(8);
    c.setTextColor(...t.footer);
    const right = `${d.number || ""} | ${n} / ${total}`;
    c.text("PLAN C / CREATIVE SOLUTIONS", ML, 824, { baseline: "alphabetic" });
    c.text(right, MR - c.getTextWidth(right), 824, { baseline: "alphabetic" });
  }

  meta(top) {
    const t = this.t, d = this.n, w = CW / 4;
    [["رقم الاتفاقية", d.number], ["تاريخ الاتفاقية", d.date], ["مدة السرية", yearsText(d.years).replace("سنتين", "سنتان")], ["مكان التحرير", d.city]]
      .forEach(([label, value], i) => {
        const x = MR - i * w;
        this.text(x, top + 14, label, 10, t.muted);
        this.fitText(x, top + 33, value || "—", 13, t.ink, w - 10);
      });
    this.rule(top + 47, ML, MR, 0.5);
    return top + 47;
  }

  partyLines(who) {
    const p = this.n[who] || {};
    // PLAN C: entity name, CR number and national address only
    const rows = who === "planc"
      ? [["السجل التجاري", p.cr], ["العنوان الوطني", p.address]]
      : [...clientIdRows(p), [isPerson(p) ? "العنوان" : "العنوان الوطني", p.address], ["البريد", p.email], ["الجوال", p.phone]];
    return { label: who === "planc" ? "الطرف الأول" : "الطرف الثاني", name: p.name || "—", rows: rows.filter((r) => r[1]) };
  }

  parties(top) {
    const w = (CW - GAP) / 2, t = this.t;
    const boxes = ["planc", "client"].map((who) => {
      const p = this.partyLines(who);
      const name = this.wrap(p.name, 14, w - 28).slice(0, 2);
      return { p, name, h: 34 + name.length * 20 + p.rows.length * 17 + 10 };
    });
    const h = Math.max(...boxes.map((b) => b.h));
    boxes.forEach(({ p, name }, i) => {
      const right = MR - i * (w + GAP);
      this.rect(right - w, top, w, h, t.box);
      const x = right - 14;
      let y = top + 22;
      this.text(x, y, p.label, 11, t.muted);
      y += 6;
      for (const line of name) { y += 20; this.text(x, y, line, 14, t.ink, "right", this.emph()); }
      y += 4;
      for (const [label, value] of p.rows) {
        y += 17;
        this.text(x, y, label, 10, t.muted);
        const lw = this.width(label, 10) + 8;
        this.fitText(x - lw, y, value, 10.5, t.ink, w - 28 - lw);
      }
    });
    return top + h;
  }

  // flowing text: every line is placed on the page, breaking pages as needed
  lines(lines, size, lead, color, weight, keep = 1) {
    if (this.y + lead * Math.min(keep, lines.length) > CONTENT_LIMIT - 4) this.newPage();
    for (const l of lines) {
      if (this.y + lead > CONTENT_LIMIT - 4) this.newPage();
      this.y += lead;
      this.text(MR, this.y, l, size, color, "right", weight);
    }
  }

  newPage() {
    this.pages.push(this.pageNo);
    this.pageNo++;
    if (!this.dry) { this.c.addPage(); this.frame(this.pageNo, this.total); }
    this.y = HEADER_LINE + 14;
  }

  sigBox(right, top, w, who) {
    const t = this.t, p = this.n[who] || {}, s = this.n.sign?.[who] || {};
    this.rect(right - w, top, w, SIG_H, t.box);
    const x = right - 14;
    this.text(x, top + 22, who === "planc" ? "الطرف الأول" : "الطرف الثاني", 11, t.muted);
    this.fitText(x, top + 42, p.name || "—", 13, t.ink, w - 28, this.emph());
    const person = who === "client" && isPerson(p);
    const rows = person
      ? [["الاسم", s.name || p.name], ["التاريخ", s.date]]
      : [["الاسم", s.name || (who === "client" ? p.rep : "")], ["الصفة", s.title || (who === "client" ? p.title : "")], ["التاريخ", s.date]];
    rows.forEach(([l, v], i) => {
      const y = top + 64 + i * 17;
      this.text(x, y, l, 10, t.muted);
      const lw = this.width(l, 10) + 8;
      if (v) this.fitText(x - lw, y, v, 10.5, t.ink, w - 28 - lw);
      else this.rule(y + 2, right - w + 14, x - lw, 0.4);
    });
    // the signature area
    const aTop = top + 126, aH = 40, aW = w - 28, aX = right - w + 14;
    this.text(x, aTop - 6, "التوقيع", 10, t.muted);
    if (!this.dry && s.img) {
      const ratio = s.w && s.h ? s.w / s.h : 3;
      let iw = aW, ih = aW / ratio;
      if (ih > aH) { ih = aH; iw = aH * ratio; }
      try {
        const fmt = /^data:image\/jpe?g/.test(s.img) ? "JPEG" : "PNG";
        this.c.addImage(s.img, fmt, aX + (aW - iw) / 2, aTop + (aH - ih) / 2 + 2, iw, ih, undefined, "FAST");
      } catch { /* a broken image leaves the line empty */ }
    }
    this.rule(aTop + aH + 3, aX, aX + aW, 0.5);
  }

  signatures() {
    const t = this.t;
    if (this.y + 30 + SIG_H > CONTENT_LIMIT) this.newPage();
    this.y += 30;
    this.text(MR, this.y, "توقيع الطرفين", HEAD + 1, t.ink, "right", this.emph());
    this.y += 12;
    const w = (CW - GAP) / 2;
    if (!this.dry) {
      this.sigBox(MR, this.y, w, "planc");
      this.sigBox(MR - w - GAP, this.y, w, "client");
    }
    this.y += SIG_H;
  }

  body() {
    const t = this.t, d = this.n;
    this.pages = [];
    this.pageNo = 1;
    if (!this.dry) this.frame(1, this.total);
    this.y = this.parties(this.meta(HEADER_LINE + 12) + 14) + 10;
    this.lines(this.wrap(preamble(d), BODY, CW), BODY, LEAD, t.ink);
    (d.clauses || []).filter((c) => c.title || c.text).forEach((c, i) => {
      this.y += 12;
      const head = this.wrap(`${clauseLabel(i)}: ${c.title || ""}`.replace(/:\s*$/, ""), HEAD, CW);
      const text = this.wrap(fillClause(c.text, d), BODY, CW);
      // a heading never ends a page alone
      if (this.y + head.length * 21 + LEAD * Math.min(2, text.length) > CONTENT_LIMIT - 4) this.newPage();
      this.lines(head, HEAD, 21, t.ink, this.emph());
      this.lines(text, BODY, LEAD, t.muted);
    });
    this.signatures();
    return this.pageNo;
  }

  build() {
    // measure first so the footers can say "n / total"
    this.dry = true;
    this.total = 1;
    this.total = this.body();
    this.dry = false;
    this.body();
    return this.c;
  }
}

// Returns the jsPDF document. assets: { fontRegular, fontBold?, logo }.
export function buildNda(nda, assets, theme) {
  return new Nda(nda, assets, theme).build();
}
