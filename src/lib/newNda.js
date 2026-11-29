import { put, list, getSetting } from "./store.js";
import { newNda } from "./nda.js";

export async function createNda(user) {
  const [all, seller] = await Promise.all([list("ndas"), getSetting("seller", null)]);
  return put("ndas", newNda(all, seller, user), user);
}
