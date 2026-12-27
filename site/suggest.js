/* Turning what Claude suggests into what the app stores. Pure functions: nothing here changes a meal. */
import { KINDS, BREATHER, DISH_UP, NAG, MAX_STAGE, cookCount, inOrder, span, reminders } from "./planner.js";
import { LIBRARY, CONTAINS, weightFor } from "./library.js";
import { kindOf } from "./words.js";
import { servesFrom, recipeFor } from "./shopping.js";

export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, "0")).join("");
export const NUM = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(v) || 0)));
const text = (v, n) => String(v ?? "").slice(0, n);

export const libraryEntry = (d) => LIBRARY.find((e) => e.key === d.lib);
/** What a dish's timings are worked out from. */
const context = (d, e, n) => ({ n, kg: Number(d.kg) || e?.kg || 0, done: d.done, rolled: !!d.rolled, frozen: !!d.frozen });

/** The stages of a library entry or a saved dish, ready to go into a meal. */
export function stagesFrom(entry, m, kg, more = {}) {
  const list = entry.mine ? entry.stages : entry.stages({ n: Number(m.guests) || 6, ...more, kg });
  return list.map((s) => ({ ...structuredClone(s), id: uid(), after: "" }));
}
/** What a saved dish keeps besides its stages, so that it isn't used again with timings for something else. */
const KEPT = ["lib", "kg", "forN", "done", "rolled", "frozen", "contains", "serveLast", "buy", "notesFor"];
export const savedFields = (d) => Object.fromEntries(KEPT.filter((k) => d[k] !== undefined).map((k) => [k, structuredClone(d[k])]));

/** What a dish weighs to start with: as it was saved, as asked for, or enough for everyone. 0 if it doesn't go by weight. */
function startingWeight(entry, guests, weight) {
  if (entry.mine) return Number(entry.kg) || 0;
  return entry.kg ? weight || weightFor(entry, guests) : 0;
}
function fieldsFromSaved(entry) {
  const out = savedFields(entry);
  // Saved before weights were kept: its name says what it is, and the editor asks how big.
  const e = !out.lib && LIBRARY.find((x) => x.kg && x.name === entry.name);
  if (e) out.lib = e.key;
  return out;
}
const fieldsFromLibrary = (entry, guests) => ({ lib: entry.key, forN: guests, ...(entry.contains ? { contains: [...entry.contains] } : {}), ...(entry.last ? { serveLast: true } : {}), ...(entry.done ? { done: "medium" } : {}) });
/** The stage of the main that gravy waits for: the roasting, or else whatever cooks it. */
function mainCooking(m) {
  const stages = inOrder(m.dishes).find((x) => x.main)?.stages;
  return stages?.find((s) => s.uses === "oven" && /roast/i.test(s.name)) || stages?.find((s) => s.uses);
}

export function dishFrom(entry, m, weight = 0) {
  const guests = Number(m.guests) || 6;
  const kg = startingWeight(entry, guests, weight);
  const d = { id: uid(), name: entry.name, order: Date.now(), readyBefore: entry.mine ? entry.readyBefore : entry.ready || 0, stages: stagesFrom(entry, m, kg) };
  Object.assign(d, entry.mine ? fieldsFromSaved(entry) : fieldsFromLibrary(entry, guests));
  if (kg) d.kg = kg;
  if (entry.main) d.main = true;
  if (entry.recipe) d.recipe = structuredClone(entry.recipe);
  const cook = entry.afterMain && mainCooking(m);
  if (cook) d.stages[0].after = cook.id;
  return d;
}

const TIMED = ["min", "space", "temp", "check", "note", "alt", "once"];
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const twin = (list, st) => list.find((s) => s.name === st.name && s.uses === st.uses);

/** A dish from the library for another weight, number of people, or way of doing it (`change` is any of kg, forN, done, rolled,
 *  frozen). Figures that were the library's become the new ones. The cook's own are left, and listed.
 *  Returns { dish, changed: ["roast 200 → 280 min"], kept: [{stage, mine, suggested}] }. */
export function retime(d, change, guests = 6) {
  const e = libraryEntry(d);
  const next = { ...d, ...change };
  if (!e) return { dish: next, changed: [], kept: [] };
  if (next.rolled && next.done === "rare") next.done = "medium";
  const n = Number(next.forN) || guests;
  const was = e.kg && !Number(d.kg) ? [] : e.stages(context(d, e, Number(d.forN) || guests));
  const now = e.stages(context(next, e, n));
  const changed = [], kept = [];
  const stages = d.stages.filter((st) => next.frozen || !(st.thaw || st.awake)).map((st) => {
    const [a, b] = [twin(was, st), twin(now, st)];
    if (!b) return st;
    const out = { ...st };
    for (const f of TIMED) {
      if (same(a?.[f], b[f]) && a) continue;
      if (a && same(st[f], a[f])) out[f] = structuredClone(b[f]);
      else if (f === "min" && st.min !== b.min) kept.push({ stage: st.name, mine: st.min, suggested: b.min });
    }
    if (out.min !== st.min) {
      const by = Math.max(st.min, out.min) < 600 ? `${st.min} → ${out.min} min` : `${span(st.min)} → ${span(out.min)}`;
      changed.push(`${st.name.toLowerCase()} ${by}`);
    }
    return out;
  });
  if (next.frozen && !d.stages.some((st) => st.thaw)) {
    const first = now.filter((s) => s.thaw || s.awake).map((s) => ({ ...structuredClone(s), id: uid(), after: "" }));
    stages.unshift(...first);
    if (first.length) changed.push(`defrosting in the fridge takes ${span(first.at(-1).min)}`);
  }
  return { dish: { ...next, stages }, changed, kept };
}

const RECIPE_LINES = { ingredients: [100, 300], method: [60, 1500] };
const lines = (v, k) => (Array.isArray(v) ? v : []).map((x) => text(x, RECIPE_LINES[k][1]).trim()).filter(Boolean).slice(0, RECIPE_LINES[k][0]);
/** A dish's recipe after Claude's answer. An empty one leaves it alone. One that was the cook's own is kept inside the new one, however many
 *  times it's changed, so that it can always be looked at and gone back to. */
export function recipeFromAi(r, old) {
  const next = { yields: text(r?.yields, 100).trim(), ingredients: lines(r?.ingredients, "ingredients"), method: lines(r?.method, "method") };
  if (!next.ingredients.length && !next.method.length) return old;
  if (!old) return { ...next, ...aiMark(r) };
  // half an answer isn't a reason to lose the other half
  for (const k of ["ingredients", "method"]) if (!next[k].length) next[k] = old[k] || [];
  if (same(next.ingredients, old.ingredients) && same(next.method, old.method)) return old;
  const own = ownRecipe(old), { feeds } = old;
  if (!next.yields) next.yields = old.yields || "";
  return { ...(old.id ? { id: old.id } : {}), ...(old.url ? { url: old.url } : {}), ...next, ...(feeds && !servesFrom(next.yields) ? { feeds } : {}), ...aiMark(r), ...(own ? { original: own } : {}) };
}
/** Marks a recipe as Claude's unless it says it copied it from the cook. */
const aiMark = (r) => (r.given ? {} : { ai: true });
/** The cook's own recipe kept in `old`, or null if Claude wrote it. */
const ownRecipe = ({ original, ai, feeds, ...was }) => original || (ai ? null : { ...was, ...(feeds ? { feeds } : {}) });

/** A dish with what Claude says about its recipe, and what that makes it contain. Its stages, and so the plan, are left alone. */
export function recipeChange(d, a) {
  const out = { ...d }, recipe = recipeFromAi(a.recipe, d.recipe);
  if (recipe) out.recipe = recipe;
  if (Array.isArray(a.contains)) { out.contains = a.contains.filter((x) => CONTAINS.includes(x)); if (d.some) out.some = d.some.filter((x) => out.contains.includes(x)); }
  return out;
}

/** Claude's "30: Take the foil off", one to a line -> [{at, text}]. */
export const onceFrom = (s) => String(s || "").split("\n").map((x) => /^\D{0,3}(\d+)\s*(?:min(?:ute)?s?\s*)?[:,–-]\s*(\S.*)$/i.exec(x.trim())).filter(Boolean).map(([, at, what]) => ({ at: Number(at), text: text(what.trim().replace(/\.$/, ""), 60) }));
/** The ones worth adding to a stage: partway through it, and not when it already has a reminder. */
export function newOnce(st, list) {
  const out = [];
  for (const x of [...(list || [])].sort((a, b) => a.at - b.at)) {
    const already = reminders({ ...st, once: [...(st.once || []), ...out] }, { s: 0, e: Number(st.min) || 0 });
    if (x.at >= 1 && x.at < st.min - 2 && x.text && !already.some((y) => Math.abs(y.t - x.at) < 3) && (st.once?.length || 0) + out.length < 8) out.push({ at: x.at, text: x.text });
  }
  return out;
}
const withOnce = (st, list) => { const add = newOnce(st, list); return add.length ? { ...st, once: [...(st.once || []), ...add].sort((a, b) => a.at - b.at) } : st; };

/** The minutes a stage should have, going by Claude's look at everything in it: only ever more, and 0 if what it has will do. */
export const longer = (st, n) => { const min = Math.round(Number(n) || 0); return min >= st.min + 2 && min <= Math.min(MAX_STAGE, st.min * 4 + 30) ? min : 0; };

/** Ops putting `steps` ({stage id: [step]}) in a dish's notes, with the number of people their amounts are for (0 if they give none), and
 *  adding `remind` ({stage id: [{at, text}]}). Reminders alone leave the notes as they are. */
export const notesOps = (d, steps, n, remind = {}) => [{ p: ["dishes", d.id, "stages"], v: d.stages.map((st) => withOnce(steps[st.id]?.length ? { ...st, how: steps[st.id] } : st, remind[st.id])) },
  ...notesForOps(d, steps, n)];
/** The op saying how many people a dish's notes are for, when `steps` change them. */
function notesForOps(d, steps, n) {
  if (!d.stages.some((st) => steps[st.id]?.length)) return [];
  if (n) return [{ p: ["dishes", d.id, "notesFor"], v: n }];
  return d.notesFor ? [{ p: ["dishes", d.id, "notesFor"], del: true }] : [];
}
/** What notes with amounts for `n` people say about scaling the dish: "all", "own", or "" if that's as it is already. */
export function amountsFor(d, n, guests) {
  const { feeds, guests: all, own, differs } = recipeFor(d, guests);
  if (!differs || (n !== feeds && n !== all)) return "";
  if ((n === feeds) === own) return "";
  return n === feeds ? "own" : "all";
}

/** What stays as it was in a stage that Claude has changed, since it isn't asked about. */
const UNASKED = ["tol", "who", "ahead", "aheadAt", "aheadDays", "how", "alt", "awake", "thaw"];
function usesFromAi(s, was, m) {
  const uses = KINDS[s.uses] ? s.uses : "";
  return was?.uses.startsWith("res:") && kindOf(m, was) === uses ? was.uses : uses;   // keep "only the top oven"
}
/** What to check before a stage is called done: null for nothing, undefined if neither Claude nor the stage says. */
function checkFromAi(s, was) {
  if (s.check_temp_c === undefined && s.check_text === undefined) return was?.check;
  const temp = s.check_temp_c > 0 ? NUM(s.check_temp_c, 30, 100) : 0;
  return temp || s.check_text ? { temp, text: text(s.check_text, 120) } : null;
}
/** A stage as Claude describes it -> a stage as the app stores it. `was` is the one it's a change to, if there is one, and `others` the ids of
 *  other dishes' stages, which it may wait for. */
function stageFromAi(s, was, m, others) {
  const uses = usesFromAi(s, was, m), check = checkFromAi(s, was);
  const hot = uses && KINDS[s.uses]?.hot;
  let after = was?.after || "";
  if (s.after_stage_id !== undefined) after = others.has(s.after_stage_id) ? s.after_stage_id : "";
  const kept = Object.fromEntries([...UNASKED, ...(s.remind_once === undefined ? ["once"] : [])].filter((k) => was?.[k] !== undefined).map((k) => [k, was[k]]));
  const made = {
    ...kept, id: was?.id || uid(), after, name: text(s.name || "Stage", 80), min: NUM(s.minutes, 1, MAX_STAGE), hands: !!s.hands, uses,
    space: uses ? Math.max(0.5, Math.min(20, Number(s.space) || 1)) : 0, temp: hot ? NUM(s.temp_fan_c || 180, 50, 300) : 0, maxWait: NUM(s.max_wait, 0, 10000),
    every: NUM(s.remind_every, 0, 600), everyText: text(s.remind_text, 60), note: text(s.note, 300), ...(check === undefined ? {} : { check }),
  };
  return withOnce(made, onceFrom(s.remind_once));
}
/** A dish as Claude describes it -> a dish as the app stores it. `old` keeps ids and links when it's a change. */
export function dishFromAi(a, m, old = null) {
  const ids = new Map((old?.stages || []).map((s) => [s.id, s]));
  const others = new Set(inOrder(m.dishes).filter((x) => x.id !== old?.id).flatMap((x) => x.stages.map((s) => s.id)));
  const d = {
    ...(old || { id: uid(), order: Date.now(), ai: true }), name: text(a.name || "Dish", 80), readyBefore: NUM(a.ready_before, -600, 10080),
    stages: (a.stages || []).slice(0, 20).map((s) => {
      const was = ids.get(s.id);
      ids.delete(s.id);
      return stageFromAi(s, was, m, others);
    }),
  };
  if (a.kg > 0) d.kg = Math.min(20, Number(a.kg));
  if (!d.stages.length) d.stages = [{ id: uid(), name: "Prepare", min: 15, hands: true, uses: "", space: 0, temp: 0, maxWait: 30 }];
  return recipeChange(d, a);
}

/* ---------- the default kitchen ---------- */

/** What's the same from one meal to the next: equipment, cooks and timing. Busy times belong to a day, so they aren't. */
export function kitchenOf(m) {
  const cooks = cookCount(m);
  return structuredClone({
    resources: m.resources, cooks, names: Object.fromEntries(Object.entries(m.names || {}).filter(([k, v]) => v && Number(k) <= cooks)),
    dishUp: m.dishUp ?? DISH_UP, breather: m.breather ?? BREATHER, nag: m.nag ?? NAG, notBefore: m.notBefore || "",
  });
}
export function sameKitchen(a, b) {
  const flat = (m) => {
    const { resources, names, ...rest } = kitchenOf(m);
    const kit = inOrder(resources).map((r) => [r.kind, r.name, Number(r.capacity), Number(r.preheat ?? KINDS[r.kind]?.preheat) || 0, r.fan !== false]);
    const byKey = ([x], [y]) => (x < y ? -1 : 1);   // keys of one object are unique, so never equal
    return JSON.stringify([kit, Object.entries(names).sort(byKey), Object.entries(rest).sort(byKey)]);
  };
  return flat(a) === flat(b);
}
/** Ops giving a meal another kitchen. A stage tied to one piece of equipment stays with it if it's there under the same
 *  id, or the same name; otherwise it can use any of that kind. */
export function kitchenOps(m, kitchen) {
  const k = kitchenOf(kitchen);
  const move = (uses) => {
    if (!uses?.startsWith("res:") || k.resources[uses.slice(4)]) return uses;
    const old = m.resources[uses.slice(4)];
    const match = old && inOrder(k.resources).find((r) => r.kind === old.kind && r.name === old.name);
    return match ? "res:" + match.id : old?.kind || uses;
  };
  return [...Object.entries(k).map(([f, v]) => ({ p: [f], v })),
    ...inOrder(m.dishes).filter((d) => d.stages.some((st) => move(st.uses) !== st.uses)).map((d) => ({ p: ["dishes", d.id, "stages"], v: d.stages.map((st) => ({ ...st, uses: move(st.uses) })) }))];
}

/* ---------- a recipe from Nimblist ---------- */

/** Recipe text without any formatting tags a site left in it; a paragraph or list item ends a line. */
const plain = (s) => String(s ?? "").replace(/<\/?(?:p|br|li|ol|ul|div|h\d)\b[^<>]*>/gi, "\n").replace(/<\/?(?:span|b|strong|i|em|a)\b[^<>]*>/gi, "").replaceAll("&nbsp;", " ").replace(/[ \t]+/g, " ").trim();
const FRACTION = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3 };

const COUNT = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, "forty-five": 45 };
/** Times in words, as figures: "half an hour", "a couple of minutes", "a minute or two". */
const figures = (s) => s.replace(/(?:(?<!\d)(\d+))?(?<!\s)\s*([½¼¾⅓⅔])/g, (_, n, f) => String((Number(n) || 0) + FRACTION[f]))
  .replace(/(?<![\d/.])(?:(\d+)\s+(?:and\s+)?)?([1-9])[/⁄]([2-9])(?![\d/])/g, (_, n, a, b) => String((Number(n) || 0) + a / b)).replace(/(\.\d+)\s+(?:of\s+)?an hour\b/gi, "$1 hours")
  .replace(/\b(?:an|one) hour and a half\b|\bone and a half hours\b/gi, "90 minutes").replace(/\bthree[- ]quarters of an hour\b/gi, "45 minutes").replace(/\b(?:a )?quarter of an hour\b/gi, "15 minutes")
  .replace(/\bhalf an hour\b/gi, "30 minutes").replace(/\b(?:a|one) (minute|hour) or (?:two|so)\b/gi, "2 $1s").replace(/\ban hour\b/gi, "1 hour").replace(/\ba couple(?: of)? (?=minutes|mins|hours)/gi, "2 ").replace(/\ba few (?=minutes|mins)/gi, "3 ")
  .replace(new RegExp(String.raw`\b(${Object.keys(COUNT).sort((a, b) => b.length - a.length).join("|")})(?=\s*(?:-|–|to|or|minutes?|mins?|hours?|hrs?)\b|\s*[-–])`, "gi"), (w) => COUNT[w.toLowerCase()])
  .replace(/(?<!\d)(\d+)\s+or\s+(?=\d+(?:\.\d+)?\s*(?:min|hour|hr))/gi, "$1-");

/** The minutes a sentence gives: "for 1 hour 20 minutes" is 80, "35-40 mins" is 40, "1½ hours" is 90, "10 minutes on each
 *  side" is 20. 0 if it gives none. The longer end of a range, so that the plan leaves room for it. */
export function minutesIn(s) {
  const t = figures(s);
  let best = 0;
  const one = String.raw`(\d+(?:\.\d+)?)(?:\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?))?`;
  for (const [, h, h2, , m, m2] of t.matchAll(new RegExp(String.raw`${one}\s*(hours?|hrs?|h)\b(?:\s*(?:and\s*)?${one}\s*(?:minutes?|mins?|m)\b)?`, "gi"))) best = Math.max(best, Number(h2 || h) * 60 + Number(m2 || m || 0));
  if (!best) for (const [, m, m2] of t.matchAll(new RegExp(String.raw`${one}\s*(?:minutes?|mins?)\b`, "gi"))) best = Math.max(best, Number(m2 || m));
  // Days only for what's done ahead: "keeps for 3 days" isn't a step.
  if (!best && /\b(soak|steep|marinate|brine|cure|prove)/i.test(t)) for (const [, d, d2] of t.matchAll(new RegExp(String.raw`${one}\s*days?\b`, "gi"))) best = Math.max(best, Number(d2 || d) * 1440);
  if (/\b(?:on )?(?:each|both|either|per) sides?\b/i.test(t)) best *= 2;
  return Math.min(MAX_STAGE, Math.round(best));
}

/** The oven temperature a sentence gives, as fan °C: the fan figure if there is one, otherwise 20 less than the other. */
export function fanTemp(s) {
  const fan = /fan(?:[ -](?:oven|assisted|forced))?\s*(?::\s*)?(\d{3})\b/i.exec(s) || /(\d{3})\s*(?:°\s*)?(?:C\s*)?(?:\(\s*)?fan\b/i.exec(s);
  if (fan) return NUM(fan[1], 50, 300);
  const c = /(\d{3})\s*(?:(?:°|º|degrees)\s*)?C\b/i.exec(s), f = /(\d{3})\s*(?:(?:°|º|degrees)\s*)?F\b/i.exec(s), gas = /gas(?: mark)?\s*(\d)\b/i.exec(s);
  let ordinary = 0;
  if (c) ordinary = Number(c[1]);
  else if (f) ordinary = Math.round(((Number(f[1]) - 32) * 5) / 9 / 5) * 5;
  else if (gas) ordinary = [0, 140, 150, 170, 180, 190, 200, 220, 230, 240][gas[1]];
  return ordinary ? NUM(ordinary - 20, 50, 300) : 0;
}

const METHOD = [
  ["oven", /\b(oven|bake|baked|roast|roasted|grill)\b/i],
  ["bbq", /\b(barbecue|bbq)\b/i],
  ["hob", /\b(simmer|boil|boiling|blanch|fry|saut[eé]|pan|saucepan|wok|sear|poach|steam|hob|stove|flame|(?:low|gentle|medium|high|medium-high) heat)\b/i],
  ["wait", /\b(rest|cool|chill|marinate|marinade|prove|soak|stand|set aside|refrigerate|fridge|freezer?)\b/i],
  ["cook", /\bcook\b/i],
  ["wait", /\b(leave|dry|sit|steep)\b/i],
];
/** Times that aren't a step of their own: part of one already given, or another way to cook it. */
const ASIDE = /\b(?:minutes|mins|hours?|time) (?:are|is) up\b|\b(?:for|in) the (?:last|final)\b|\bslow[- ]cook|\bon (?:high|low) for\b|\bout of the fridge\b|\bpre-?heat\b|\bheat (?:the |your )?oven\b/i;
const NAMES = {
  oven: [[/\broast/i, "Roast"], [/\bbake/i, "Bake"], [/\bgrill/i, "Grill"]],
  hob: [[/\bsimmer/i, "Simmer"], [/\bpoach/i, "Poach"], [/\bsteam/i, "Steam"], [/\bfry|\bsaut|\bsear/i, "Fry"], [/\bboil/i, "Boil"], [/\bblanch/i, "Blanch"]],
  bbq: [],
  wait: [[/\bmarina/i, "Marinate"], [/\bprove/i, "Prove"], [/\bsoak|\bsteep/i, "Soak"], [/\bchill(?:ed|ing)?\b|\brefrigerate|\bfridge/i, "Chill"], [/\bcool/i, "Cool"], [/\brest\b|\bstand\b/i, "Rest"], [/\bdry\b/i, "Dry"]],
};

const OTHERWISE = { oven: "Cook in the oven", hob: "Cook", wait: "Leave", bbq: "Barbecue" };
const SLOW = /\bslow[- ]cook|\bon (?:high|low) for\b/i;
const BY_WEIGHT = /\b(?:per|for every|for each)\s+(?:\d+\s*)?(?:kg|g|lb|kilo|pound|gram)/i;

/** A recipe's method, a step to a line, without their numbers. */
function methodLines(instructions) {
  // Text copied from a page can be broken mid-sentence: a line that starts in lower case carries on the one before.
  const joined = plain(instructions).replace(/([^.!?:;\s])[ \t]*\n+[ \t]*(?=[a-z])/g, "$1 ");
  return joined.split(/\n+|(?<=\.)\s+(?=\d+\.\s)/).map((x) => plain(x).replace(/^(?:step\s*)?\d+\s*[.):]\s*/i, "")).filter(Boolean);
}
/** How a sentence says to cook, as one of NAMES, going by `what` it says. `cook` is the stages before it and `temp` the oven's, if it's been set. */
function methodIn(s, what, temp, cook) {
  const uses = METHOD.find(([, re]) => re.test(what))?.[0];
  if (uses !== "cook") return uses;
  // "Cook for 20 minutes"
  if (temp && /\b(?:golden|risen|bubbling|crisp)/i.test(s)) return "oven";
  return cook.findLast((x) => x.uses)?.uses || (temp ? "oven" : "hob");
}
/** Whether a sentence's time isn't a step of its own. An oven set for later is mentioned with the job before it: "Heat the oven to 180C and cook for 25 minutes" still counts. */
const isAside = (s) => (ASIDE.test(s) && !/\boven\b.*\b(?:cook|bake|roast)\b/i.test(s)) || SLOW.test(s);
/** The stage a sentence gives, or null if there's no time in it, or nothing to say what it's for. */
function stageIn(s, temp, cook, m) {
  const min = minutesIn(s.replace(/\bevery\s+[\d-–]+\s*(?:minutes?|mins?)/gi, ""));
  const what = s.replace(/\b(?:remove|take|lift|bring)\b[^.;]*?\b(?:from|out of) the oven\b/i, "");
  let uses = methodIn(s, what, temp, cook);
  if (uses === "bbq" && !Object.values(m.resources || {}).some((x) => x.kind === "bbq")) uses = "hob";
  if (!min || !uses || isAside(s)) return null;
  const waits = uses === "wait";
  return { name: NAMES[uses].find(([re]) => re.test(what))?.[1] || OTHERWISE[uses], min, hands: uses === "hob" && /\b(fry|saut|sear|stir)/i.test(s), uses: waits ? "" : uses, space: waits ? 0 : 1,
    temp: uses === "oven" ? temp || 180 : 0, maxWait: waits ? 30 : 5, note: text(s, 300) };
}
/** Adds a stage to `cook`, or its minutes to the last one if that's the same thing going on for longer. */
function addStage(cook, st) {
  const last = cook.at(-1);
  if (last?.uses === st.uses && last.name === st.name && last.temp === st.temp) {
    last.min = Math.min(MAX_STAGE, last.min + st.min);
    last.note = text(`${last.note} ${st.note}`, 300);
  } else cook.push(st);
}
/** The stages in a method, a sentence at a time: {cook, temp, byWeight}. `temp` is the last oven temperature it gives. */
function readMethod(method, m) {
  const cook = [];
  let temp = 0, byWeight = false;
  // "Roast for 20 minutes, then turn it down and cook for an hour" is two times, not one.
  for (const s of method.flatMap((x) => x.split(/(?<=[.!;])\s+|,?(?<!\s)\s+(?:and\s+)?then\s+/))) {
    temp = fanTemp(s) || temp;
    // A time by weight ("20 minutes per 500g") isn't how long it takes, and would be far too short.
    if (BY_WEIGHT.test(s)) { byWeight = true; continue; }
    const st = cook.length < 12 && stageIn(s, temp, cook, m);
    if (st) addStage(cook, st);
  }
  return { cook, temp, byWeight };
}
/** What may be wrong with the stages read from a method, for the cook to look at. `total` is the recipe's own, and `come` what they come to. */
function doubtOf({ cook, temp, byWeight }, total, come) {
  if (temp && !cook.some((st) => st.uses === "oven")) return " The oven is heated, but no time in it could be read: add one.";
  if (byWeight) return " It gives a time by weight, which you need to work out and put in.";
  if (cook.length && total - come > 10) return ` It says ${span(total)} in all, but these come to ${span(come)}, so something may be missing.`;
  return "";
}

/** A Nimblist recipe -> a dish. The stages are read from the times in its method, a sentence at a time, with what's left
 *  of its total time as preparation. A starting point: `comment` says to check it. */
export function dishFromRecipe(r, m) {
  const method = methodLines(r.instructions);
  const read = readMethod(method, m);
  const { cook } = read, about = plain(r.about);
  const known = cook.reduce((a, st) => a + st.min, 0);
  const prep = { name: cook.length ? "Prepare" : "Make", min: cook.length ? NUM(r.minutes - known, 10, 60) : NUM(r.minutes || 30, 5, 600), hands: true, uses: "", space: 0, temp: 0, maxWait: 30, note: "" };
  const stages = [prep, ...cook].map((st) => ({ every: 0, everyText: "", ...st, id: uid(), after: "" }));
  const doubt = doubtOf(read, r.minutes, known + prep.min);
  const makes = r.yields ? ` It makes ${text(r.yields, 60)}, and you're ${Number(m.guests) || "?"}: amounts and times aren't scaled.` : "";
  return {
    comment: `${cook.length ? "These stages were read from the recipe's method. They're only the times it gives: add any for heating a pan or water, draining, or mixing. Check them against it below, and use a thermometer for meat." : "The method gives no cooking times this could read, so there's one stage to change."}${doubt}${makes}`,
    dish: { id: uid(), name: text(r.title, 80), order: Date.now(), readyBefore: 0, stages,
      recipe: { ...(r.id ? { id: r.id, url: r.url } : {}), yields: text(r.yields, 100), ...(about ? { about: text(about, 2000) } : {}), ingredients: (r.ingredients || []).slice(0, 100).map((x) => text(plain(x), 300)), method: method.slice(0, 60).map((x) => text(x, 1500)) } },
  };
}

const HEAD = { ingredients: /^(?:the )?ingredients?\b.{0,24}$/i, method: /^(?:the )?(?:method|directions?|instructions?|preparation|steps|how to make(?: it)?)\s*:?$/i,
  end: /^(?:nutrition|nutritional|notes?|tips?|comments?|reviews?|related|you may also like|more recipes|equipment|did you make this|leave a (?:comment|reply)|recipe by)\b.{0,60}$/i };
const JUNK = /^(?:advert(?:isement)?|sponsored|jump to recipe|print(?: recipe)?|save(?: recipe)?|share(?: this)?|pin(?: it)?|rate this.*|subscribe.*|sign up.*|newsletter.*|cookies?\b.*|metric|us customary|\d+x|\W+)$/i;
const AMOUNT = /^(?:[-•*▢□]\s*)?(?:\d|[½¼¾⅓⅔]|a (?:pinch|handful|knob|splash|little|few)\b|pinch\b|handful\b)/i;

/** How a page says what a recipe makes. */
const YIELDS = new RegExp([
  String.raw`\b(?:serves|feeds)\s*(?::\s*)?\d+(?:\s*(?:-|–|to)\s*\d+)?`,
  String.raw`\b(?:servings|yield)\s*(?::\s*)?\d+[^\n]{0,20}`,
  String.raw`\bmakes\s+[^.\n]{1,40}`,
  String.raw`\b\d+\s+(?:servings|portions)\b`,
].join("|"), "i");

/** A recipe that's been pasted in -> the same shape as one from Nimblist, for dishFromRecipe(). Goes by its headings if it has any;
 *  otherwise short lines that start with an amount are ingredients, and what follows them is the method. */
export function recipeFromText(raw, name = "") {
  const all = plain(raw).split(/\n+/).map((x) => x.trim()).filter((x) => x && !JUNK.test(x));
  const is = (re) => all.findIndex((x) => re.test(x));
  const like = (x) => AMOUNT.test(x) && x.length < 120 && !/[.!?]\s+[A-Z]/.test(x) && !x.endsWith(".") && !/^\d+\s*[.):]/.test(x);
  const facts = all.join("\n");
  const m = is(HEAD.method);
  let i = is(HEAD.ingredients), from = m + 1, listed = [];
  if (i >= 0) listed = all.slice(i + 1, m > i ? m : undefined);
  else {
    i = all.findIndex(like);
    if (i >= 0) listed = all.slice(i, m > i ? m : undefined);
  }
  if (m < 0) {        // no heading for the method: it starts after the last line that reads like an ingredient
    const last = listed.findLastIndex(like);
    from = i < 0 ? 0 : all.indexOf(listed[Math.max(0, last)], i) + 1;
    listed = last < 0 ? [] : listed.slice(0, last + 1);
  }
  const rest = all.slice(from), end = rest.findIndex((x) => HEAD.end.test(x));
  const yields = YIELDS.exec(facts)?.[0] || "";
  const time = (word) => { const x = new RegExp(String.raw`\b${word}(?:\s+time)?\s*:?\s*([^\n]{1,40})`, "i").exec(facts.slice(0, 3000)); return x ? minutesIn(x[1]) : 0; };
  const heading = all.slice(0, Math.max(0, i)).find((x) => !HEAD.ingredients.test(x) && !/^(?:serves|prep|cook|total|makes)\b/i.test(x));
  return { title: name.trim() || (heading || "").slice(0, 80) || "Pasted recipe", yields: yields.replace(/^(?:servings|yield)\s*:?\s*/i, "Serves "), minutes: time("total") || time("prep(?:aration)?") + time("cook(?:ing)?"),
    ingredients: listed.filter((x) => !HEAD.ingredients.test(x)).map((x) => x.replace(/^[-•*▢□]\s*/, "")), instructions: rest.slice(0, end < 0 ? undefined : end).join("\n") };
}

/** Claude's draft menu -> dishes, in the order they were suggested. A library dish is built here, so its timings are the
 *  library's own; the rest are Claude's. Mains go in first so that gravy can find the one it waits for. */
export function menuDishes(picked, m) {
  const draft = { ...m, dishes: { ...m.dishes } };
  const picks = picked.map((x, k) => ({ x, k, entry: LIBRARY.find((e) => e.key === x.library_key) }));
  const order = Date.now();
  for (const { x, k, entry } of [...picks].sort((a, b) => !!b.entry?.main - !!a.entry?.main)) {
    const d = entry ? dishFrom(entry, draft, Math.min(20, Number(x.kg) || 0)) : dishFromAi(x, draft);
    d.order = order + k;
    draft.dishes[d.id] = d;
  }
  return inOrder(draft.dishes).filter((d) => !m.dishes[d.id]);
}
const usualWeight = (e) => (e.kg ? ` (by weight, usually ${e.kg} kg)` : "");
export const libraryText = () => LIBRARY.map((e) => `${e.key}: ${e.name}${usualWeight(e)}`).join("\n");

/* ---------- a different number of people ---------- */

const FIELDS = {
  min: (v) => `${v} min`,
  space: (v, st) => {
    const k = KINDS[st.uses];
    if (!k) return `${v} `;
    return `${v} ${v === 1 ? k.unit : k.units}`;
  },
};
/** A stage with the FIELDS the library now gives it (`now`, where it gave `was`), saying what changed in `bits`. */
function rescaled(st, was, now, edited, bits) {
  const next = { ...st };
  for (const f of Object.keys(FIELDS)) if ((edited ? was[f] !== now[f] : true) && now[f] !== st[f]) {
    next[f] = now[f];
    bits.push(`${st.name.toLowerCase()} ${st[f]} → ${FIELDS[f](now[f], st)}`);
  }
  // what goes with the minutes: when to put it in, and what the note says about them
  if (next.min !== st.min) for (const f of ["once", "note"]) if (same(st[f], was?.[f]) && now[f] !== undefined) next[f] = structuredClone(now[f]);
  return next;
}

/** Which library dishes would be suggested differently for `guests` people than for the number the meal has now.
 *  [{d, edited, text, stages}]: `edited` ones no longer match the library, so the cook has changed them. */
export function resize(m, guests) {
  const out = [];
  for (const d of inOrder(m.dishes)) {
    const e = LIBRARY.find((x) => x.key === d.lib);
    if (!e) continue;
    const at = (n) => e.stages({ ...context(d, e, n), n });
    // A joint's weight follows the number of people, but only if they say so: it may have been bought.
    const kg = e.per && Number(d.kg) ? weightFor(e, guests) : 0;
    if (kg && kg !== Number(d.kg)) {
      const { dish, changed } = retime(d, { kg, forN: guests }, Number(m.guests) || 6);
      out.push({ d, joint: true, edited: false, kg, text: [`${d.kg} → ${kg} kg`, ...changed].join(", "), stages: dish.stages });
      continue;
    }
    const [was, now] = [at(Number(d.forN) || Number(m.guests) || 6), at(guests)];
    const list = d.stages.filter((st) => !st.thaw && !st.awake);
    const matches = (all, own = all.filter((s) => !s.thaw && !s.awake)) => own.length === list.length && own.every((s, i) => ["name", "min", "hands", "uses", "space", "temp", "maxWait"].every((f) => (s[f] || 0) === (list[i][f] || 0)));
    const edited = !Array.from({ length: 60 }, (_, k) => k + 1).some((n) => matches(at(n)));
    const bits = [];
    const stages = d.stages.map((st) => {
      const i = now.findIndex((s) => s.name === st.name && s.uses === st.uses);
      if (i < 0) return { ...st };
      const next = rescaled(st, was[i], now[i], edited, bits);
      // and the room it would take up in its second choice
      const alt = now[i].alt;
      if (alt && st.alt && !same(st.alt, alt) && same(st.alt, was[i].alt)) {
        next.alt = { ...alt };
        bits.push(`${KINDS[alt.uses].name.toLowerCase()} ${st.alt.space} → ${alt.space} ${KINDS[alt.uses].units}`);
      }
      return next;
    });
    if (bits.length) out.push({ d, edited, text: bits.join(", "), stages });
  }
  return out;
}

/* ---------- a copy of a meal, in a file ---------- */

const KEY = /^[A-Za-z0-9_-]{1,64}$/;
const has = (k) => typeof k === "string" && Object.hasOwn(KINDS, k);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
/** Things kept by a stage's id: what was ticked off, or how it went. */
const byStage = (map, make) => Object.fromEntries(Object.entries(map && typeof map === "object" ? map : {}).filter(([k, x]) => KEY.test(k) && x && typeof x === "object").slice(0, 500).map(([k, x]) => [k, make(x)]));
const tap = (t) => ({ s: num(t.s), ...(t.e === undefined ? {} : { e: num(t.e) }), ...(t.ext ? { ext: num(t.ext) } : {}), ...(KEY.test(t.res) ? { res: t.res } : {}), ...(t.alt ? { alt: true } : {}) });
const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
const rows = (map, make) => Object.fromEntries(Object.values(map && typeof map === "object" ? map : {}).filter((x) => x && typeof x === "object" && KEY.test(x.id)).slice(0, 100).map((x) => [x.id, make(x)]));
/** Everything worth keeping, as a file: {id: document}. Never the settings, which have the keys in them. */
export const bundle = (docs) => JSON.stringify({ dinnertime: 1, docs }, null, 1);

/** What a stage from a file uses: a kind of equipment, a particular one, or nothing. */
const stageUses = (u) => (has(u) || /^res:[A-Za-z0-9_-]{1,64}$/.test(u) ? u : "");
/** A stage's reminders partway through, as {once} if it has any that make sense. */
function cleanOnce(list) {
  const once = (Array.isArray(list) ? list : []).filter((x) => x && typeof x === "object").map((x) => ({ at: NUM(x.at, 1, MAX_STAGE), text: str(x.text, 60) })).filter((x) => x.text).slice(0, 8);
  return once.length ? { once } : {};
}
/** A dish from a file somebody else may have made: only the fields this app knows, in shapes it can use. */
function cleanStage(s) {
  const out = { id: KEY.test(s?.id) ? s.id : uid(), name: str(s?.name, 80) || "Stage", min: NUM(s?.min, 1, MAX_STAGE), hands: !!s?.hands, uses: stageUses(s?.uses),
    space: Math.min(20, Math.max(0, Number(s?.space) || 0)), temp: NUM(s?.temp, 0, 300), maxWait: NUM(s?.maxWait, 0, 10080), every: NUM(s?.every, 0, 600), everyText: str(s?.everyText, 60), note: str(s?.note, 300), after: KEY.test(s?.after) ? s.after : "" };
  Object.assign(out, cleanOnce(s?.once));
  if (Array.isArray(s?.how)) out.how = s.how.map((x) => str(x, 200)).filter(Boolean).slice(0, 8);
  if (s?.check && typeof s.check === "object") out.check = { temp: NUM(s.check.temp, 0, 100), text: str(s.check.text, 120) };
  if (s?.tol !== undefined) out.tol = NUM(s.tol, 0, 60);
  if (["eve", "morning", "at"].includes(s?.ahead)) Object.assign(out, { ahead: s.ahead, aheadAt: /^\d\d:\d\d$/.test(s.aheadAt) ? s.aheadAt : "09:00", aheadDays: NUM(s.aheadDays, 0, 7) });
  if (/^-?[1-6]$/.test(s?.who)) out.who = s.who;
  if (has(s?.alt?.uses)) out.alt = { uses: s.alt.uses, min: NUM(s.alt.min, 1, MAX_STAGE), temp: NUM(s.alt.temp, 0, 300), space: Math.min(20, Math.max(0.5, Number(s.alt.space) || 1)) };
  for (const k of ["awake", "thaw"]) if (s?.[k]) out[k] = true;
  return out;
}
const cleanRecipe = (r) => ({ ...(/^https?:\/\//.test(r.url) ? { url: str(r.url, 500) } : {}), yields: str(r.yields, 100), ...(str(r.about, 2000) ? { about: str(r.about, 2000) } : {}),
  ingredients: (Array.isArray(r.ingredients) ? r.ingredients : []).slice(0, 100).map((x) => str(x, 300)), method: (Array.isArray(r.method) ? r.method : []).slice(0, 60).map((x) => str(x, 1500)),
  ...(Number(r.feeds) > 0 ? { feeds: NUM(r.feeds, 1, 60) } : {}), ...(r.ai ? { ai: true } : {}) });
/** The same, with the cook's own recipe if Claude's has it inside. */
function cleanRecipes(r) {
  const out = cleanRecipe(r);
  if (r.original && typeof r.original === "object") out.original = cleanRecipe(r.original);
  return out;
}
/** What a dish's timings are for. */
function cleanBasis(d) {
  const out = {};
  if (LIBRARY.some((e) => e.key === d.lib)) out.lib = d.lib;
  if (Number(d.kg) > 0) out.kg = Math.min(20, Number(d.kg));
  if (Number(d.forN) > 0) out.forN = NUM(d.forN, 1, 60);
  if (["rare", "medium", "well"].includes(d.done)) out.done = d.done;
  return out;
}
function cleanDish(d) {
  const stages = (Array.isArray(d.stages) ? d.stages : []).slice(0, 30).map(cleanStage);
  const out = { id: d.id, name: str(d.name, 80) || "Dish", order: Number(d.order) || 0, readyBefore: NUM(d.readyBefore, -1440, 10080), stages: stages.length ? stages : [cleanStage({ name: "Prepare", min: 15, hands: true, maxWait: 30 })] };
  Object.assign(out, cleanBasis(d));
  for (const k of ["main", "ai", "rolled", "frozen", "serveLast"]) if (d[k]) out[k] = true;
  if (["all", "own"].includes(d.amounts)) out.amounts = d.amounts;
  if (Number(d.notesFor) > 0) out.notesFor = NUM(d.notesFor, 1, 200);
  for (const k of ["contains", "some"]) if (Array.isArray(d[k])) out[k] = d[k].filter((x) => CONTAINS.includes(x));
  if (d.recipe && typeof d.recipe === "object") out.recipe = cleanRecipes(d.recipe);
  return out;
}
/** What's in such a file: { meals: [meal], dishes: [saved dish], kitchen }, cleaned, or null if it isn't one. */
export function unbundle(raw) {
  let data;
  try { data = JSON.parse(raw); } catch { return null; }
  const docs = data?.dinnertime && data.docs && typeof data.docs === "object" ? Object.values(data.docs) : null;
  if (!docs) return null;
  const kit = (m) => {
    const resources = rows(m.resources, (r) => ({ id: r.id, name: str(r.name, 40) || "Equipment", kind: has(r.kind) ? r.kind : "other", capacity: Math.min(20, Math.max(0.5, Number(r.capacity) || 1)), order: Number(r.order) || 0,
      ...(has(r.kind) && KINDS[r.kind].hot ? { preheat: NUM(r.preheat ?? KINDS[r.kind].preheat, 0, 60) } : {}), ...(r.kind === "oven" ? { fan: r.fan !== false } : {}) }));
    return kitchenOf({ resources, cooks: NUM(m.cooks || 1, 1, 6), names: Object.fromEntries(Object.entries(m.names && typeof m.names === "object" ? m.names : {}).filter(([k]) => /^[1-6]$/.test(k)).map(([k, v]) => [k, str(v, 20)])),
      dishUp: NUM(m.dishUp ?? DISH_UP, 0, 60), breather: NUM(m.breather ?? BREATHER, 0, 30), nag: NUM(m.nag ?? NAG, 0, 60), notBefore: /^\d\d:\d\d$/.test(m.notBefore) ? m.notBefore : "" });
  };
  const meals = docs.filter((m) => m?.kind === "meal" && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(m.serveAt) && Date.parse(m.serveAt)).slice(0, 200).map((m) => ({
    kind: "meal", name: str(m.name, 80) || "Dinner", serveAt: m.serveAt, guests: NUM(m.guests || 6, 1, 60), ...kit(m),
    busy: rows(m.busy, (b) => ({ id: b.id, name: str(b.name, 40) || "Busy", from: str(b.from, 5), to: str(b.to, 5), who: /^[1-6]$/.test(b.who) ? b.who : "", order: Number(b.order) || 0 })),
    diets: rows(m.diets, (p) => ({ id: p.id, name: str(p.name, 30), need: str(p.need, 20), order: Number(p.order) || 0 })),
    dishes: rows(m.dishes, cleanDish), notes: str(m.notes, 4000), lastTime: str(m.lastTime, 4000), schedule: null, live: null, alerts: [], ...(m.quiet ? { quiet: true } : {}),
    // what's been done is kept, but it isn't being cooked here: it's as if those jobs had been ticked off early
    early: byStage((m.live || m.paused)?.stages || m.early, tap),
    shop: { ticked: Object.fromEntries(Object.keys(m.shop?.ticked && typeof m.shop.ticked === "object" ? m.shop.ticked : {}).filter((k) => KEY.test(k)).slice(0, 500).map((k) => [k, true])), own: rows(m.shop?.own, (x) => ({ id: x.id, name: str(x.name, 100), order: num(x.order) })) },
    ...(m.cooked && typeof m.cooked === "object" ? { cooked: { startedAt: num(m.cooked.startedAt), finishedAt: num(m.cooked.finishedAt), target: num(m.cooked.target), served: num(m.cooked.served) || null,
      stages: byStage(m.cooked.stages, (x) => ({ dish: str(x.dish, 80), name: str(x.name, 80), min: num(x.min), s: num(x.s), e: num(x.e), ps: num(x.ps), pe: num(x.pe) })) } } : {}) }));
  const saved = docs.filter((d) => d?.kind === "library").flatMap((d) => Object.values(rows(d.dishes, cleanDish)));
  const kitchen = docs.find((d) => d?.kind === "kitchen");
  return { meals, dishes: saved, kitchen: kitchen ? kit(kitchen) : null };
}
