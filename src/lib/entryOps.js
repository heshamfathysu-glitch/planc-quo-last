// Creating an accounts entry with the next number of its series.
import { put, list } from "./store.js";
import { newEntry } from "./accounts.js";

export async function createEntry(kind, user, from) {
  const all = await list("entries");
  return put("entries", newEntry(kind, all, from), user);
}
