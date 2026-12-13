// Send a file from the browser. Phones open the share sheet (WhatsApp, Mail,
// Drive...) with the file attached; where the browser cannot share files
// (most computers) the file is downloaded to attach by hand.
export function saveFile(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const canShareFiles = () => {
  try { return !!navigator.canShare?.({ files: [new File(["x"], "x.pdf", { type: "application/pdf" })] }); } catch { return false; }
};

// "shared" | "cancelled" | "downloaded"
export async function shareFile(blob, name, title, text = "") {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title, ...(text ? { text } : {}) });
      return "shared";
    } catch (e) {
      if (e?.name === "AbortError") return "cancelled";
    }
  }
  saveFile(blob, name);
  return "downloaded";
}
