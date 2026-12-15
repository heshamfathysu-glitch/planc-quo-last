// What «المحاسب الغبي» learns, kept in the Firestore collection
// accountantMemory so the whole team shares it. Plain records, no AI:
//   words      { map: { word: serviceKey } }   a typed word means a service
//   services   { list: [{ key, label }] }       services added in the chat
//   defaults   { dueDays, validDays, payMethod } the usual answers
//   c_<hash>   { name, invType, payMethod, dueDays, prices: { key: net } }
// Prices stay in Firestore only (the repository is public).
import { norm, words } from "./chatText.js";

export const MEM = "accountantMemory";

export const emptyMemory = () => ({ words: {}, services: [], defaults: {}, clients: {} });

const hash = (s) => {
  let h = 5381;
  for (const ch of norm(s)) h = ((h << 5) + h + ch.codePointAt(0)) >>> 0;
  return h.toString(36);
};
export const clientDocId = (name) => `c_${hash(name)}`;

export async function loadMemory(db) {
  const mem = emptyMemory();
  for (const d of (await db.list(MEM)) || []) {
    if (d.id === "words") mem.words = d.map || {};
    else if (d.id === "services") mem.services = d.list || [];
    else if (d.id === "defaults") mem.defaults = d;
    else if (d.id?.startsWith("c_") && d.name) mem.clients[norm(d.name)] = d;
  }
  return mem;
}

export const clientMemory = (mem, name) => (name && mem?.clients?.[norm(name)]) || null;

// "تصوير منيو" → menu_photo: one record per word the user taught
export async function rememberWord(db, mem, text, key, user) {
  const w = norm(text);
  if (!w || !key) return mem;
  mem.words = { ...mem.words, [w]: key };
  await db.put(MEM, { id: "words", map: mem.words }, user);
  return mem;
}
export async function forgetWord(db, mem, w, user) {
  const { [w]: _gone, ...rest } = mem.words;
  mem.words = rest;
  await db.put(MEM, { id: "words", map: rest }, user);
  return mem;
}

// the service a learned word points to, if the text is (or contains) it
export function learnedKeys(mem, text) {
  const t = norm(text);
  const tw = new Set(words(t));
  return Object.entries(mem?.words || {})
    .filter(([w]) => t === w || t.includes(w) || (w.length >= 3 && tw.has(w)))
    .map(([w, key]) => ({ word: w, key }));
}

export async function rememberService(db, mem, label, user) {
  const clean = String(label || "").trim();
  const found = mem.services.find((s) => norm(s.label) === norm(clean));
  if (found) return found;
  const s = { key: `c:${hash(clean)}`, label: clean };
  mem.services = [...mem.services, s];
  await db.put(MEM, { id: "services", list: mem.services }, user);
  return s;
}
export async function forgetService(db, mem, key, user) {
  mem.services = mem.services.filter((s) => s.key !== key);
  await db.put(MEM, { id: "services", list: mem.services }, user);
  return mem;
}

// after an invoice or quote: the client's usual type, payment, due days and
// the price of each service (before VAT)
export async function rememberClient(db, mem, name, patch, user) {
  if (!name) return mem;
  const k = norm(name);
  const old = mem.clients[k] || { id: clientDocId(name), name, prices: {} };
  const rec = { ...old, ...patch, name, prices: { ...(old.prices || {}), ...(patch.prices || {}) } };
  for (const key of Object.keys(rec)) if (rec[key] === undefined) delete rec[key];
  mem.clients = { ...mem.clients, [k]: rec };
  await db.put(MEM, rec, user);
  return mem;
}
export async function forgetClientPrice(db, mem, name, key, user) {
  const rec = clientMemory(mem, name);
  if (!rec) return mem;
  const { [key]: _gone, ...prices } = rec.prices || {};
  return rememberClientReplace(db, mem, { ...rec, prices }, user);
}
async function rememberClientReplace(db, mem, rec, user) {
  mem.clients = { ...mem.clients, [norm(rec.name)]: rec };
  await db.put(MEM, rec, user);
  return mem;
}
export async function forgetClient(db, mem, name) {
  const rec = clientMemory(mem, name);
  if (!rec) return mem;
  await db.remove(MEM, rec.id);
  const { [norm(name)]: _gone, ...rest } = mem.clients;
  mem.clients = rest;
  return mem;
}

export async function rememberDefaults(db, mem, patch, user) {
  mem.defaults = { ...mem.defaults, ...patch, id: "defaults" };
  await db.put(MEM, mem.defaults, user);
  return mem;
}

export async function clearMemory(db, mem) {
  for (const d of (await db.list(MEM)) || []) await db.remove(MEM, d.id);
  return Object.assign(mem, emptyMemory());
}
