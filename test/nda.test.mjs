import fs from "fs";
import { buildNda } from "../src/pdf/nda.js";
import { newNda, nextNdaNumber, fillClause, statusOf, missingNda, shareCopy, yearsText, DEFAULT_CLAUSES } from "../src/lib/nda.js";

const ok = (c, m) => { if (!c) throw new Error(m); };
const rd = (p) => new Uint8Array(fs.readFileSync(p));
const assets = { fontRegular: rd("src/assets/fonts/IBMPlexSansArabic-Regular.ttf"), fontBold: rd("src/assets/fonts/IBMPlexSansArabic-Bold.ttf"), logo: rd("src/assets/logo_navy.png") };

ok(nextNdaNumber([{ number: "NDA-2026-0007" }, { number: "NDA-2025-0100" }], "2026") === "NDA-2026-0008", "number series");
ok(yearsText(2) === "سنتين" && yearsText(3) === "3 سنوات" && yearsText(1) === "سنة واحدة", "years text");

// made-up parties (sample data only)
const seller = { name: "منشأة تجريبية", cr: "1010000000", district: "حي النموذج", city: "جدة" };
const nda = newNda([], seller, { name: "موظف" }, { date: "2026-11-29" });
ok(nda.number === "NDA-2026-0001" && nda.city === "جدة" && nda.clauses.length === DEFAULT_CLAUSES.length, "new nda");
ok(fillClause("{{years}} في {{city}}", nda) === "سنتين في جدة", "placeholders");
ok(missingNda(nda).includes("اسم الطرف الثاني"), "missing client");
ok(statusOf(nda) === "draft", "draft");

nda.client = { name: "عميل تجريبي", rep: "ممثل العميل", title: "المدير العام", cr: "4030000000", email: "a@b.c" };
// a tiny 1x1 PNG as a signature
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
nda.sign.planc = { name: "موظف", title: "مدير", date: "2026-11-29", img: png, w: 300, h: 100 };
nda.shareId = "tok";
ok(statusOf(nda) === "sent", "sent");
ok(!shareCopy(nda).sign.client.img && shareCopy(nda).sign.planc.img === png && !("shareId" in shareCopy(nda)), "share copy");
nda.sign.client = { name: "ممثل العميل", title: "المدير العام", date: "2026-11-30", img: png, w: 300, h: 100 };
ok(statusOf(nda) === "signed", "signed");

const doc = buildNda(nda, assets, null);
const pages = doc.getNumberOfPages();
ok(pages >= 2 && pages <= 4, "pages " + pages);
// many long clauses still paginate
const long = { ...nda, clauses: Array.from({ length: 25 }, (_, i) => ({ id: String(i), title: "بند " + i, text: DEFAULT_CLAUSES[0].text })) };
ok(buildNda(long, assets, null).getNumberOfPages() > pages, "long paginates");
if (process.env.OUT) fs.writeFileSync(process.env.OUT, Buffer.from(doc.output("arraybuffer")));
console.log("nda ok", pages, "pages");
