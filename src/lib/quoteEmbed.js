// Quote PDFs exported by the app carry the quote's data inside the PDF, in
// the document keywords (invisible, no change to the page), the same way
// invoices do (invoiceEmbed.js). «المحاسب الغبي» reads it back exactly when a
// quote file is attached in the chat.
const TAG = "planc-quote:1:";

const toB64 = (s) => {
  const bytes = new TextEncoder().encode(s);
  let out = "";
  bytes.forEach((b) => { out += String.fromCharCode(b); });
  return btoa(out);
};
const fromB64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

export function embedQuote(data) {
  const { pdf_title: _t, ...rest } = data || {};
  return TAG + toB64(JSON.stringify(rest));
}

export function readQuoteKeywords(keywords) {
  const s = String(keywords || "").trim();
  if (!s.startsWith(TAG)) return null;
  try {
    const o = JSON.parse(fromB64(s.slice(TAG.length)));
    return o?.pages ? o : null;
  } catch {
    return null;
  }
}
