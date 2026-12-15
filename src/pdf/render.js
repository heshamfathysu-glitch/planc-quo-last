// Browser side: load the fixed assets once, then build PDFs on demand.
import { buildQuote } from "./engine.js";
import { embedQuote } from "../lib/quoteEmbed.js";
import regularUrl from "../assets/fonts/IBMPlexSansArabic-Regular.ttf?url";
import boldUrl from "../assets/fonts/IBMPlexSansArabic-Bold.ttf?url";
import logoUrl from "../assets/logo_navy.png?url";
import semiUrl from "../assets/fonts/IBMPlexSansArabic-SemiBold.ttf?url";
import sigLogoUrl from "../assets/logo_signature.png?url";
import sigCoverUrl from "../assets/logo_signature_cover.png?url";

let assetsP = null;
const bytes = (u) => fetch(u).then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b));

export function loadAssets() {
  assetsP ||= Promise.all([bytes(regularUrl), bytes(boldUrl), bytes(logoUrl)])
    .then(([fontRegular, fontBold, logo]) => ({ fontRegular, fontBold, logo }));
  return assetsP;
}

// the Signature template's extra font and logos load the first time it is used
let sigP = null;
function loadSignatureAssets() {
  sigP ||= Promise.all([loadAssets(), bytes(semiUrl), bytes(sigLogoUrl), bytes(sigCoverUrl), import("./signature.js")])
    .then(([base, fontSemi, logo, logoCover, mod]) => ({ assets: { ...base, fontSemi, logo, logoCover }, build: mod.buildSignature }))
    .catch((e) => { sigP = null; throw e; }); // try again next time
  return sigP;
}

// the SOLID template (Arabic and English) uses the same logos as Signature
let solidP = null;
function loadSolidAssets() {
  solidP ||= Promise.all([loadAssets(), bytes(sigLogoUrl), bytes(sigCoverUrl), import("./solid.js")])
    .then(([base, logo, logoCover, mod]) => ({ assets: { ...base, logo, logoCover }, build: mod.buildSolid }))
    .catch((e) => { solidP = null; throw e; });
  return solidP;
}

// extra: { seller } for the Signature and SOLID footers (commercial
// registration) and the SOLID bank details
export async function renderQuote(data, pricing, theme, extra = {}) {
  let doc, warnings;
  if (data.template === "solid" || data.template === "solid_en") {
    const { assets, build } = await loadSolidAssets();
    ({ doc, warnings } = build(data, assets, pricing, { seller: extra.seller }));
  } else if (data.template === "signature") {
    const { assets, build } = await loadSignatureAssets();
    ({ doc, warnings } = build(data, assets, pricing, { seller: extra.seller }));
  } else {
    const assets = await loadAssets();
    ({ doc, warnings } = buildQuote(data, assets, pricing, theme));
  }
  // the quote's data rides along invisibly, so the chat can read the file back
  doc.setDocumentProperties({ keywords: embedQuote(data) });
  const blob = doc.output("blob");
  return { blob, url: URL.createObjectURL(blob), warnings };
}

export async function downloadQuote(data, pricing, theme, extra) {
  const { url } = await renderQuote(data, pricing, theme, extra);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${data.quote_no || "quote"} - ${data.client || ""}.pdf`.replace(/[\\/:*?"<>|]+/g, "-");
  document.body.appendChild(a); // some browsers ignore the file name on detached links
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// invoices use the same fonts, logo and theme as quotes
export async function renderInvoice(inv, theme) {
  const [{ buildInvoice }, assets] = await Promise.all([import("./invoice.js"), loadAssets()]);
  const blob = buildInvoice(inv, assets, theme).output("blob");
  return { blob, url: URL.createObjectURL(blob) };
}

export async function downloadInvoice(inv, theme) {
  const { url } = await renderInvoice(inv, theme);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${inv.number || "invoice"} - ${inv.buyer?.name || ""}.pdf`.replace(/[\\/:*?"<>|]+/g, "-");
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// collection invoice (payment request) for one installment of an invoice
export async function downloadCollection(inv, index, theme) {
  const [{ buildCollection }, { collectionOf }, assets] = await Promise.all([import("./invoice.js"), import("../lib/invoice.js"), loadAssets()]);
  const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10); // Saudi date
  const blob = buildCollection(inv, index, assets, theme, today).output("blob");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${collectionOf(inv, index).number} - ${inv.buyer?.name || ""}.pdf`.replace(/[\\/:*?"<>|]+/g, "-");
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// non-disclosure agreements use the same fonts, logo and theme as quotes
export async function renderNda(nda, theme) {
  const [{ buildNda }, assets] = await Promise.all([import("./nda.js"), loadAssets()]);
  const blob = buildNda(nda, assets, theme).output("blob");
  return { blob, url: URL.createObjectURL(blob) };
}

export const ndaFileName = (nda) => `${nda.number || "NDA"} - ${nda.client?.name || ""}.pdf`.replace(/[\\/:*?"<>|]+/g, "-");

export async function downloadNda(nda, theme) {
  const { url } = await renderNda(nda, theme);
  const a = document.createElement("a");
  a.href = url;
  a.download = ndaFileName(nda);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// phones: the share sheet (WhatsApp, mail...) with the PDF attached;
// elsewhere the file is downloaded
export async function shareNda(nda, theme) {
  const { blob, url } = await renderNda(nda, theme);
  URL.revokeObjectURL(url);
  const file = new File([blob], ndaFileName(nda), { type: "application/pdf" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: `اتفاقية عدم إفصاح ${nda.number || ""}` });
      return "shared";
    } catch (e) {
      if (e?.name === "AbortError") return "cancelled";
    }
  }
  await downloadNda(nda, theme);
  return "downloaded";
}

// accounts reports (statement of account, debtors, creditors, register)
export async function renderReport(spec, theme) {
  const [{ buildReport }, assets] = await Promise.all([import("./report.js"), loadAssets()]);
  return buildReport(spec, assets, theme).output("blob");
}
