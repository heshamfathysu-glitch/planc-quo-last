// Opens a prepared message in Claude (claude.ai or the Claude app), so the
// work runs on the user's own Claude subscription: no API key, no server,
// no cost per use. The message is always copied too, because a long one
// does not fit in a link and has to be pasted.
import { toast } from "../ui.jsx";

const NEW_CHAT = "https://claude.ai/new";
// Arabic grows about six times when put in a link; keep links short enough
// for every browser
const MAX_LINK = 7000;

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // older Safari: copy through a hidden text box
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { /* not allowed */ }
    ta.remove();
    return ok;
  }
}

export function claudeLink(text) {
  const q = encodeURIComponent(text);
  return q.length <= MAX_LINK ? `${NEW_CHAT}?q=${q}` : NEW_CHAT;
}

// call straight from a click, so the new tab is not blocked
export function openInClaude(text, { attach } = {}) {
  const link = claudeLink(text);
  const copied = copyText(text);
  window.open(link, "_blank", "noopener");
  copied.then((ok) => {
    const paste = link === NEW_CHAT ? "الرسالة طويلة: الصقها في Claude (لصق) ثم أرسلها." : "";
    const extra = attach ? ` ${attach}` : "";
    toast(ok ? `تم فتح Claude ونسخ الرسالة. ${paste}${extra}`.trim() : `تم فتح Claude. ${extra}`.trim());
  });
}
