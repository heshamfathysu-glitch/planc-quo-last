// «المحاسب الغبي» chat engine. It walks the steps in src/data/accountantFlow.js:
// each step says a message (a text template the admin can override), offers
// options and/or a text box or file, and says which step comes next. No AI:
// typed text is matched with the word rules in chatText.js.
//
// State is plain JSON (kept in the browser): { step, ctx, msgs, hist }.
// A step:
//   say      "text with {vars}"           vars(ctx, env) fills the {vars}
//   options  [ {label, value, next, go} ] or (ctx, env) => [...]
//   input    "options" | "text" | "number" | "date" | "multi" | "file"
//   onText(ctx, text, env), onFile(ctx, file, env), onMulti(ctx, values, env)
//   next     "stepId" or (ctx, env) => "stepId"
//   run(ctx, env)   a step that does something and moves on by itself
//   skip(ctx, env)  pass this step
//   card(ctx, env)  a summary card under the message
// go / onText / run return { ctx, next, say, again, card }: again = ask the
// same step again (a wrong answer, or after a download).
import { bestMatch, norm } from "./chatText.js";

export const MISUNDERSTOOD = "ما فهمت 🤔 اختر من الأزرار أو اكتب بطريقة ثانية.";
const BACK = ["رجوع", "ارجع", "back"];
const HOME = ["القائمه", "القائمة", "من جديد", "الغاء", "إلغاء", "ابدا", "ابدأ", "menu"];

let seq = 0;
const mid = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;

export function fill(template, vars = {}) {
  return String(template || "").replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ""));
}

export function sayOf(flow, id, ctx, env) {
  const step = flow.steps[id];
  const text = env.texts?.[id] || step.say || "";
  return fill(text, step.vars ? step.vars(ctx, env) : {});
}

async function optionsOf(step, ctx, env) {
  const o = typeof step.options === "function" ? await step.options(ctx, env) : step.options || [];
  return o.filter(Boolean);
}

const clock = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const bot = (text, extra = {}) => ({ id: mid(), from: "bot", text, at: clock(), ...extra });
const me = (text, extra = {}) => ({ id: mid(), from: "me", text, at: clock(), ...extra });

export const newState = () => ({ step: null, ctx: {}, msgs: [], hist: [] });

// the question of a step, as a bot message with its buttons
async function ask(flow, state, id, env) {
  const step = flow.steps[id];
  const opts = await optionsOf(step, state.ctx, env);
  const card = step.card ? await step.card(state.ctx, env) : null;
  state.msgs.push(bot(sayOf(flow, id, state.ctx, env), {
    step: id,
    input: step.input || (opts.length ? "options" : "text"),
    options: opts.map((o) => ({ label: o.label, value: o.value, ...(o.claude ? { claude: o.claude } : {}), ...(o.on ? { on: true } : {}), ...(o.now ? { now: true } : {}) })),
    ...(step.placeholder ? { placeholder: step.placeholder } : {}),
    ...(card ? { card } : {}),
  }));
  state.step = id;
}

const nextOf = (step, ctx, env) => (typeof step.next === "function" ? step.next(ctx, env) : step.next);

function pushSay(state, say, card) {
  for (const t of [].concat(say || [])) if (t) state.msgs.push(bot(t));
  if (card) state.msgs.push(bot("", { card }));
}

// go to a step, running action steps on the way, until one asks something
export async function enter(flow, state, id, env) {
  for (let guard = 0; guard < 40; guard++) {
    const step = flow.steps[id];
    if (!step) throw new Error(`no step ${id}`);
    if (step.skip?.(state.ctx, env)) { id = nextOf(step, state.ctx, env); continue; }
    if (step.run) {
      let r;
      try { r = (await step.run(state.ctx, env)) || {}; } catch (e) {
        state.msgs.push(bot(`⚠️ ${e?.message || e}`));
        r = { next: step.onError || "root" };
      }
      if (r.ctx) state.ctx = { ...state.ctx, ...r.ctx };
      pushSay(state, r.say, r.card);
      id = r.next || nextOf(step, state.ctx, env);
      continue;
    }
    await ask(flow, state, id, env);
    return state;
  }
  throw new Error("too many steps");
}

export async function start(flow, env, ctx = {}) {
  const state = newState();
  state.ctx = ctx;
  return enter(flow, state, flow.start, env);
}

const clone = (x) => JSON.parse(JSON.stringify(x ?? null));

// the user answered: { value } (a button), { values } (several), { text }
// or { file }
export async function reply(flow, state, input, env) {
  state = { ...state, msgs: [...state.msgs], hist: [...state.hist] };
  const step = flow.steps[state.step];
  const text = input.text != null ? String(input.text).trim() : null;

  // words that work anywhere
  if (text && BACK.includes(norm(text))) return back(flow, state, env);
  if (text && HOME.map(norm).includes(norm(text))) {
    state.msgs.push(me(text));
    state.hist.push({ step: state.step, ctx: clone(state.ctx), at: state.msgs.length - 1 });
    state.ctx = {};
    return enter(flow, state, flow.start, env);
  }

  const opts = await optionsOf(step, state.ctx, env);
  const shown = input.value !== undefined ? opts.find((o) => o.value === input.value)?.label ?? String(input.value)
    : input.values ? opts.filter((o) => input.values.includes(o.value)).map((o) => o.label).join("، ") || "—"
      : input.file ? `📎 ${input.file.name}` : text;
  state.msgs.push(me(shown || "", input.file ? { file: input.file.name } : {}));
  const snap = { step: state.step, ctx: clone(state.ctx), at: state.msgs.length - 1 };

  let r;
  try {
    r = await answer(step, state.ctx, input, text, opts, env);
  } catch (e) {
    r = { again: true, say: `⚠️ ${e?.message || e}` };
  }
  if (!r) r = { again: true, say: MISUNDERSTOOD };
  if (r.again) {
    if (r.ctx) state.ctx = { ...state.ctx, ...r.ctx };
    pushSay(state, r.say, r.card);
    await ask(flow, state, state.step, env);
    return state;
  }
  state.hist.push(snap);
  if (r.ctx) state.ctx = { ...state.ctx, ...r.ctx };
  pushSay(state, r.say, r.card);
  const next = r.next || nextOf(step, state.ctx, env);
  return enter(flow, state, next, env);
}

async function answer(step, ctx, input, text, opts, env) {
  if (input.file) {
    if (!step.onFile) return { again: true, say: "هذه الخطوة لا تحتاج ملفا. استخدم الأزرار." };
    return step.onFile(ctx, input.file, env);
  }
  if (input.values) return step.onMulti ? step.onMulti(ctx, input.values, env) : null;
  let opt = null;
  if (input.value !== undefined) opt = opts.find((o) => o.value === input.value) || null;
  else if (text) {
    // a typed answer: the step's own rule first (numbers, dates, names),
    // then the closest button
    if (step.onText) {
      const r = await step.onText(ctx, text, env);
      if (r) return r;
    }
    opt = bestMatch(text, opts);
  }
  if (!opt) return null;
  const r = opt.go ? (await opt.go(ctx, env)) || {} : {};
  return { ...r, next: r.next || opt.next };
}

// one step back: the last answer is undone and its question asked again
export async function back(flow, state, env) {
  const h = state.hist.pop();
  if (!h) return state;
  state.ctx = h.ctx;
  state.msgs = state.msgs.slice(0, h.at);
  // drop the old question too; it is asked again with fresh options
  while (state.msgs.length && state.msgs[state.msgs.length - 1].from === "bot" && state.msgs[state.msgs.length - 1].step === h.step) state.msgs.pop();
  await ask(flow, state, h.step, env);
  return state;
}

// change an earlier answer: go back to the moment it was given
export async function rewind(flow, state, msgId, env) {
  state = { ...state, msgs: [...state.msgs], hist: [...state.hist] };
  const at = state.msgs.findIndex((m) => m.id === msgId);
  const i = state.hist.findIndex((h) => h.at === at);
  if (i < 0) return state;
  const h = state.hist[i];
  state.hist = state.hist.slice(0, i);
  state.ctx = h.ctx;
  state.msgs = state.msgs.slice(0, h.at);
  while (state.msgs.length && state.msgs[state.msgs.length - 1].from === "bot" && state.msgs[state.msgs.length - 1].step === h.step) state.msgs.pop();
  await ask(flow, state, h.step, env);
  return state;
}
