// Attachments for accounts entries, kept in Firestore (collection
// accountFiles, one document per file) so nothing needs Firebase Storage.
// A Firestore document holds at most 1 MB, so photos are shrunk in the
// browser and other files are limited to 700 KB.
import { put, get, remove, newId } from "./store.js";

export const MAX_FILE = 700 * 1024;
const MAX_SIDE = 1600;

const readAsDataURL = (blob) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});

// photo -> JPEG, longest side 1600 px, lower quality until it fits
async function shrinkImage(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error("تعذر فتح الصورة. جرّب صورة JPG أو PNG."); }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, w, h);
  g.drawImage(bmp, 0, 0, w, h);
  for (const q of [0.82, 0.7, 0.55, 0.4]) {
    const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", q));
    if (blob && blob.size <= MAX_FILE) return blob;
  }
  throw new Error("الصورة كبيرة جدا حتى بعد تصغيرها.");
}

const jpgName = (n) => String(n || "صورة").replace(/\.[^.]+$/, "") + ".jpg";

// returns the meta kept on the entry: { id, name, type, size, at }
export async function addAttachment(file, entryId, user) {
  let blob = file, name = file.name || "ملف", type = file.type || "application/octet-stream";
  if (type.startsWith("image/") && !/svg/.test(type)) {
    blob = await shrinkImage(file);
    name = jpgName(name);
    type = "image/jpeg";
  } else if (blob.size > MAX_FILE) {
    throw new Error(`الملف أكبر من ${Math.round(MAX_FILE / 1024)} كيلوبايت. صغّره أو صوّره بالكاميرا.`);
  }
  const data = await readAsDataURL(blob);
  const id = newId();
  await put("accountFiles", { id, entryId, name, type, size: blob.size, data }, user);
  return { id, name, type, size: blob.size, at: new Date().toISOString() };
}

export async function attachmentBlob(id) {
  const f = await get("accountFiles", id);
  if (!f?.data) throw new Error("المرفق غير موجود");
  const res = await fetch(f.data);
  return { blob: await res.blob(), name: f.name, type: f.type };
}

export const removeAttachment = (id) => remove("accountFiles", id);

export const sizeText = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} م.ب` : `${Math.max(1, Math.round(n / 1024))} ك.ب`);
