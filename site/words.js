/* Putting a meal into words: for the page, for alerts, and for Claude. Pure functions, no DOM; everything returned is
 * plain text, so it still has to go through esc() on its way into the page. */
import {
  KINDS, TOLERANCE, BREATHER, asPlaced, DISH_UP, span, toMin, isHot, dial, inOrder, resourcesFor, cookCount, cookName, busyTimes, liveStages, liveItems, drift, floating,
} from "./planner.js";
import { LIBRARY } from "./library.js";
import { agenda, readings } from "./cooking.js";
import { dietText } from "./diets.js";
import { recipeFor, shoppingList } from "./shopping.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const plural = (n, one, many = one + "s") => `${n} ${Number(n) === 1 ? one : many}`;

const clockFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
export const dayFmt = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" });
const shortDay = new Intl.DateTimeFormat("en-GB", { weekday: "short" });
export const clock = (t) => clockFmt.format(t * 60000);
export const dayKey = (t) => new Date(t * 60000).toDateString();
/** 14:05, or "Thu 14:05" when it isn't on the same day as `ref`. */
export const when = (t, ref) => (dayKey(t) === dayKey(ref) ? clock(t) : `${shortDay.format(t * 60000)} ${clock(t)}`);
export { localInput } from "./planner.js";
/** What the serving time of a meal is called, when it may only be the soonest it could be. */
export function servingLabel(m) {
  if (!m.asap || m.live) return "Serving";
  return floating(m) ? "Serving, if you start now" : "Serving, at the soonest";
}

/* ---------- stages ---------- */

export function kindOf(m, st) {
  if (!st.uses.startsWith("res:")) return st.uses;
  return m?.resources[st.uses.slice(4)]?.kind || "other";
}

export function place(m, stage, it) {
  const st = asPlaced(stage, it);
  if (!st.uses) return "";
  const res = m.resources[it?.res] || resourcesFor(m, st)[0];
  if (!res) return KINDS[st.uses]?.name || "equipment";
  const bits = [res.name];
  const k = KINDS[res.kind];
  if (isHot(res) && st.temp) {
    // While cooking, say what a shared oven is really set to, not just what this dish would like.
    const set = m.live?.dials?.[res.id]?.t;
    const shared = set && set !== Number(st.temp) && Math.abs(set - st.temp) <= (st.tol ?? TOLERANCE);
    bits.push(shared ? `${dial(res, set)}°C (ideally ${dial(res, st.temp)}°C)` : `${dial(res, st.temp)}°C`);
  }
  if (res.capacity > 1) bits.push(plural(Number(st.space) || 1, k.unit, k.units));
  return bits.join(", ");
}
/** "Sam" when there's more than one cook to choose from, otherwise "". */
export const whose = (m, st, it) => (st.hands && it?.cook && cookCount(m) > 1 ? cookName(m, it.cook) : "");
export const describe = (m, st, it) => [place(m, st, it), span(asPlaced(st, it).min), st.hands ? whose(m, st, it) || "hands-on" : ""].filter(Boolean).join(" · ");

export const ovenText = (m, o) => {
  const res = m.resources[o.res];
  if (!res) return "";
  if (o.kind === "off") return `Turn ${res.name} off`;
  return o.kind === "preheat" ? `Turn ${res.name} on to ${dial(res, o.temp)}°C` : `Change ${res.name} to ${dial(res, o.temp)}°C`;
};
export const readyText = (d) => {
  const r = Number(d.readyBefore) || 0;
  if (r === 0) return "with the meal";
  return r > 0 ? `${span(r)} before` : `${span(-r)} after`;
};
export const AHEAD = { eve: "The evening before", morning: "In the morning", at: "At a set time" };
export const aheadText = (st) => {
  if (st.ahead !== "at") return (AHEAD[st.ahead] || "").toLowerCase();
  const days = Number(st.aheadDays) ? `, ${plural(Number(st.aheadDays), "day")} before` : "";
  return `at ${st.aheadAt}${days}`;
};

/** The equipment a stage needs, for needsText(). */
function kitBits(m, st) {
  const only = st.uses.startsWith("res:") ? m.resources[st.uses.slice(4)] : null;
  const k = st.uses.startsWith("res:") && !only ? null : KINDS[kindOf(m, st)];
  if (!st.uses) return [];
  const bits = [only?.name || k?.name || "Removed equipment"];
  if (k?.hot && st.temp) bits.push(`${st.temp}°C fan`);
  if (k) bits.push(plural(Number(st.space) || 1, k.unit, k.units));
  return bits;
}

/** What a stage needs, on one line, for when its settings are folded away: "Main oven, 160°C fan, 2 shelves". */
export function needsText(m, st) {
  const bits = kitBits(m, st);
  if (st.hands) bits.push(st.uses ? "hands-on" : "Hands-on");
  const who = st.hands ? Number(st.who) || 0 : 0;
  if (who) bits.push(who < 0 ? `anyone but ${cookName(m, -who)}` : cookName(m, who));
  if (st.alt?.uses) bits.push(`or ${(KINDS[kindOf(m, st.alt)]?.name || "other kit").toLowerCase()}`);
  if (!bits.length) bits.push("Just time, nothing to do");
  if (st.ahead) bits.push(aheadText(st));
  return bits.join(", ");
}

/** What tells the cook a stage is really done: {temp, text}, or null. A dish added before checks existed has the library's. */
export function checkOf(d, st) {
  if (st.check !== undefined) return st.check;
  const e = LIBRARY.find((x) => x.key === d.lib);
  return e?.stages({ n: 6, kg: e.kg || 0, done: d.done }).find((s) => s.name === st.name && s.uses === st.uses)?.check || null;
}
export const checkAsk = (c) => (c.temp ? `Has it reached ${c.temp}°C in the thickest part?` : "Is it done?");

export const alertWords = (m) => ({
  start: (d, st, it) => [describe(m, st, it), st.note].filter(Boolean).join("\n"),
  end: (d, st) => {
    const next = d.stages[d.stages.indexOf(st) + 1];
    const check = checkOf(d, st);
    return [check && [checkAsk(check), check.text].filter(Boolean).join(" "), next ? `Next: ${next.name}` : "Ready to serve", st.note].filter(Boolean).join("\n");
  },
});

/** An alert's title as it should be said, not read. */
export const spoken = (title) => title.replaceAll("°C", " degrees").replace(/(?<!\s)\s*[:·]\s*(?!\d\d)/g, ", ").replace(/\s+/g, " ").trim();

/** "today", "tomorrow", "in 3 days" or "2 days ago", by the calendar, not by the hour. */
export function daysAway(t, now) {
  const midnight = (x) => { const d = new Date(x * 60000); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5; };
  const n = midnight(t) - midnight(now);
  if (n === 0) return "today";
  if (Math.abs(n) === 1) return n > 0 ? "tomorrow" : "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

/** The run sheet's rows (runSheet()) without what goes without saying: a stage finishing just as the dish's next one
 *  starts isn't listed, and several finishing together, or several reminders at once, are one row with `all` of them. */
export function tidyRows(rows, items) {
  const out = [];
  for (const r of rows) {
    if (r.type === "end" && r.next && items[r.next.id]?.s === r.t) continue;
    const last = out.at(-1);
    if ((r.type === "end" || r.type === "remind") && last?.type === r.type && last.t === r.t) out[out.length - 1] = { ...last, all: [...(last.all || [last]), r] };
    else out.push(r);
  }
  return out;
}

/* ---------- where are we? ---------- */

/** One of agenda()'s rows, in a few words. */
function rowText(m, r) {
  if (r.oven) return ovenText(m, r.oven);
  return r.dishup ? "dish up" : `${r.d.name}: ${r.nudge?.text ?? r.st.name}`;
}

/** When something that's cooking will be done. */
function cookingText(m, r, now) {
  if (r.t <= now) return `${r.d.name}: time is up.`;
  if (kindOf(m, asPlaced(r.st, r.it)) === "oven") return `${r.d.name} comes out at ${clock(r.t)}.`;
  return `${rowText(m, r)} finishes at ${clock(r.t)}.`;
}

/** The meal in a sentence or two. Worked out here, so it's there with no server. */
export function statusLine(m, now) {
  const { due, running, next } = agenda(m, now);
  const s = m.schedule;
  const slip = drift(m, now);
  if (!due.length && !running.length && !next.length) return "Everything's done.";
  const out = [];
  if (m.live.served) out.push(`Dinner was served at ${clock(m.live.served)}.`);
  else if (slip && !slip.unplanned) out.push(`Running ${span(slip.by)} behind for ${clock(s.serve)}.`);
  else out.push(`On time for ${clock(s.serve)}.`);
  const cooking = running.find((r) => r.st?.uses && !r.st.hands);
  if (cooking) out.push(cookingText(m, cooking, now));
  if (due.length) {
    const more = due.length > 2 ? `, and ${due.length - 2} more` : "";
    out.push(`To do now: ${due.slice(0, 2).map((r) => rowText(m, r)).join(", and ")}${more}.`);
  } else if (next[0] && next[0].t < Infinity) {
    const free = Math.round(next[0].t - now);
    const busy = running.some((r) => r.st?.hands);
    const spare = !busy && free >= 2 ? `, so you have ${span(free)} free` : "";
    out.push(`Next is ${rowText(m, next[0])} at ${when(next[0].t, now)}${spare}.`);
  }
  return out.join(" ");
}

/** Why the plan has slipped, to follow "Dinner moves ...": "" if it hasn't. */
function slipReason(slip, live) {
  if (!slip || slip.unplanned) return "";
  const { dish, stage } = slip;
  const before = dish.stages[dish.stages.indexOf(stage) - 1];
  const on = [stage, before].find((st) => st && live[st.id]?.state === "running");
  return on ? ` because ${dish.name} is still on "${on.name}"` : ` because ${dish.name}: ${stage.name} hasn't started`;
}

/** What a new plan changes, in a few sentences. `m` is the meal as it is, with any edits that come with the plan. */
export function replanSummary(m, p, now, was = m.schedule) {
  const out = [];
  const by = p.serve - was.serve;
  const live = liveStages(m, now);
  const why = slipReason(drift({ ...m, schedule: was }, now), live);
  if (by) out.push(`Dinner moves ${span(Math.abs(by))} ${by > 0 ? "later" : "earlier"}, to ${clock(p.serve)}${by > 0 ? why : ""}.`);
  else out.push(`Dinner stays at ${clock(p.serve)}.`);
  const moved = inOrder(m.dishes).flatMap((d) => d.stages.map((st) => ({ d, st, was: was.items[st.id]?.s, is: p.items[st.id].s })))
    .filter((x) => live[x.st.id].state === "waiting" && x.was !== undefined && Math.abs(x.is - x.was) >= 5);
  const cooking = moved.filter((x) => x.st.uses && !x.st.hands).sort((a, b) => Math.abs(b.is - b.was) - Math.abs(a.is - a.was)).slice(0, 2);
  for (const x of cooking) out.push(`${x.d.name}: ${x.st.name} now starts at ${clock(x.is)}.`);
  const over = new Map(was.issues.filter((i) => i.kind === "wait").map((i) => [i.stage, i.over]));
  for (const i of p.issues.filter((x) => x.kind === "wait" && x.over - (over.get(x.stage) || 0) >= 5).slice(0, 2)) out.push(`${m.dishes[i.dish].name} will sit ${span(i.over)} longer than ideal.`);
  for (const [id, v] of Object.entries(p.late)) if (v > (was.late?.[id] || 0)) out.push(`${m.dishes[id].name} will be ${span(v)} late.`);
  return out.join(" ");
}

/* ---------- for Claude ---------- */

/** A piece of equipment as a line of kitchenText(). */
function resourceText(m, r) {
  const k = KINDS[r.kind];
  let fan = "";
  if (r.kind === "oven") fan = r.fan === false ? ", conventional" : ", fan";
  const heats = isHot(r) ? `, takes ${r.preheat ?? k.preheat} min to heat up` : "";
  let setTo = "";
  if (m.live && isHot(r)) {
    const set = m.live.dials?.[r.id]?.t;
    if (set) {
      const onDial = dial(r, set) === set ? "" : ` (${dial(r, set)} on its dial)`;
      setTo = `, now set to ${set}C fan${onDial}`;
    } else setTo = ", not confirmed on";
  }
  return `[resource_id ${r.id}] ${r.name}: ${k.name}, ${plural(r.capacity, k.unit, k.units)}${fan}${heats}${setTo}`;
}

export const kitchenText = (m) => {
  const names = m.names ? ` (${Array.from({ length: cookCount(m) }, (_, k) => cookName(m, k + 1)).join(", ")})` : "";
  return [...inOrder(m.resources).map((r) => resourceText(m, r)), `Cooks: ${cookCount(m)}${names}`, `People eating: ${m.guests}`, ...dietText(m)].join("\n");
};

const at = (t) => `${shortDay.format(t * 60000)} ${clock(t)}`;

/** A dish's recipe as text for Claude, as it's written. Where the meal is for a different number, each amount that can be scaled has the one
 *  the page shows beside it, so that the two never disagree. */
export function recipeText(d, guests) {
  const r = d.recipe;
  if (!r) return "";
  const { feeds, factor, own: asIs, differs, lines } = recipeFor(d, guests);
  const scaled = factor !== 1;
  let which = "";
  if (differs) {
    let decided = `The cook hasn't said whether to scale it. The amounts for ${guests} are beside the recipe's own.`;
    if (asIs) decided = "The cook has decided not to scale this one: use the recipe's own amounts.";
    else if (d.amounts) decided = `The cook has decided to scale it: use the amounts for ${guests}.`;
    which = ` This meal is for ${guests}. ${decided}`;
  }
  const own = r.original;
  let writer = "";
  if (r.ai) writer = own ? ", as changed by you from the cook's own, which is below it" : ", written by you";
  const makes = r.yields || (feeds ? `enough for ${feeds}` : "an amount it doesn't give");
  const notesFor = d.notesFor ? ` The amounts in its stages' "how" are for ${d.notesFor}.` : "";
  const forGuests = (k) => (scaled && lines[k].scaled ? ` (for ${guests}: ${lines[k].text})` : "");
  return [`Recipe for ${d.name}${writer}. It makes ${makes}.${which}${notesFor}`,
    ...(r.about ? [`About it: ${r.about}`] : []),
    "Ingredients:", ...(r.ingredients || []).map((x, k) => `- ${x}${forGuests(k)}`),
    "Method:", ...(r.method || []).map((x, k) => `${k + 1}. ${x}`),
    ...(own ? [`The cook's own recipe, before that. It makes ${own.yields || "an amount it doesn't give"}.`, "Ingredients:", ...(own.ingredients || []).map((x) => `- ${x}`), "Method:", ...(own.method || []).map((x, k) => `${k + 1}. ${x}`)] : [])].join("\n");
}

/** What a stage uses, for stageText(): which one is only said when there's a choice. */
function usesText(m, st, it) {
  const kind = kindOf(m, st);
  if (!st.uses) return "";
  const several = Object.values(m.resources).filter((r) => r.kind === kind).length > 1;
  let where = "";
  if (st.uses.startsWith("res:")) where = ` (only ${m.resources[st.uses.slice(4)]?.name || "removed equipment"})`;
  else if (several && it?.res) where = ` (in ${m.resources[it.res]?.name})`;
  return `${KINDS[kind]?.name || "equipment"} x${st.space}${where}`;
}

function altText(m, st, it) {
  if (!st.alt?.uses) return "";
  const planned = it?.alt ? " (that's where it's planned)" : "";
  return `or in the ${KINDS[kindOf(m, st.alt)]?.name.toLowerCase()} for ${st.alt.min} min${planned}`;
}

function handsText(m, st, it) {
  if (!st.hands) return "";
  const who = whose(m, st, it);
  return who ? `hands-on (${who})` : "hands-on";
}

function checkText(check) {
  if (!check) return "";
  const what = [check.temp ? `${check.temp}C` : "", check.text].filter(Boolean).join(", ");
  return `check before it's done: ${what}`;
}

const reminderTexts = (st) => [st.every ? `reminder every ${st.every} min: ${st.everyText}` : "", ...(st.once || []).map((x) => `reminder once, ${x.at} min in: ${x.text}`)];

/** A stage as a line of mealText(). `it` is its place in the schedule, `state` how far it's got and `names` what every stage is called. */
function stageText(m, d, st, { it, state, names, full }) {
  const bits = [`${st.min} min`, handsText(m, st, it), usesText(m, st, it),
    st.temp ? `${st.temp}C fan, give or take ${st.tol ?? TOLERANCE}` : "", `max_wait ${st.maxWait || 0}`, ...reminderTexts(st),
    st.after && names[st.after] ? `can't start until "${names[st.after]}" has finished (after_stage_id ${st.after})` : "", st.ahead ? `to be done ${aheadText(st)}` : "",
    checkText(checkOf(d, st)), altText(m, st, it),
    ...readings(m, st.id).slice(-3).map((x) => `${x.t}C inside at ${clock(x.at)}`), st.note ? `note: ${st.note}` : "", full && st.how?.length ? `how: ${st.how.join(" / ")}` : "", state];
  const slot = it ? `; scheduled ${at(it.s)} to ${clock(it.e)}` : "";
  return `  - [id ${st.id}] ${st.name}: ${bits.filter(Boolean).join(", ")}${slot}`;
}

/** The meal as text for Claude: settings, dishes with ids, and the current schedule in clock times. With `full`, also each dish's recipe,
 *  the cook's notes and the shopping list: everything a question might be about. */
export function mealText(m, now, { full = true } = {}) {
  const s = m.schedule;
  const live = m.live ? liveStages(m, now) : null;
  const items = m.live ? liveItems(m, now) : s?.items || {};
  const names = Object.fromEntries(inOrder(m.dishes).flatMap((d) => d.stages.map((st) => [st.id, `${d.name}: ${st.name}`])));
  const stage = (d, st) => stageText(m, d, st, { it: items[st.id], state: live ? live[st.id].state : "", names, full });
  const busy = busyTimes(m).map((b) => {
    if (b.early) return `No hands-on jobs ${b.name}`;
    const who = b.who ? `${cookName(m, b.who)} is busy` : "Nobody is free";
    return `${who} ${clock(b.s)} to ${clock(b.e)}: ${b.name}`;
  });
  const dishLine = (d) => {
    const kg = d.kg ? `, ${d.kg} kg` : "";
    const contains = d.contains?.length ? `, contains ${d.contains.join(", ")}` : "";
    const late = s?.late?.[d.id] ? `, expected ${span(s.late[d.id])} late` : "";
    return `Dish ${d.name} [dish_id ${d.id}], ready ${readyText(d)} (ready_before ${d.readyBefore || 0})${kg}${contains}${d.serveLast ? ", goes straight to the table" : ""}${late}`;
  };
  let expected = s && s.serve !== s.target ? ` (currently expected ${at(s.serve)})` : "";
  if (m.asap && !m.live) expected += `, which is the soonest it can be${floating(m) ? " if cooking starts now" : ""}: the cook wants it as soon as possible`;
  let state = ", still planning";
  if (m.live) state = ", cooking under way";
  else if (m.cooked) state = ", finished";
  return [
    `Meal: ${m.name}`, `Serving: ${at(toMin(m.serveAt))}${expected}`,
    `Now: ${at(now)}${state}`, kitchenText(m),
    `Left free for dishing up: ${s?.dishUp ?? m.dishUp ?? DISH_UP} min before serving. Breather after prep jobs: ${m.breather ?? BREATHER} min.`, ...busy, "",
    ...inOrder(m.dishes).flatMap((d) => [dishLine(d),
      ...d.stages.map((st) => stage(d, st)), ...(full && d.recipe ? [recipeText(d, m.guests).replace(/^/gm, "    ")] : [])]), "",
    s?.issues.length ? "Compromises the scheduler had to make:\n" + s.issues.map((i) => "- " + i.text).join("\n") : "The schedule has no compromises.",
    ...(full ? shopText(m) : []), ...(m.cooked ? ["", cookedText(m)] : []), ...(m.lastTime ? ["", `Notes from last time: ${m.lastTime}`] : []),
  ].join("\n");
}

function shopText(m) {
  const list = shoppingList(m);
  return list.length ? ["", "Shopping list:", ...list.map((r) => `- ${r.amount ? r.amount + " " : ""}${r.name}${r.ticked ? " (got it)" : ""}`)] : [];
}

function cookedText(m) {
  const c = m.cooked;
  const served = c.served ? ` and served at ${clock(c.served)}` : "";
  return [`What really happened. Dinner was planned for ${clock(c.target)}${served}.`,
    ...Object.values(c.stages).map((x) => `- ${x.dish}: ${x.name}: planned ${clock(x.ps)} to ${clock(x.pe)}, really ${clock(x.s)} to ${x.e > x.s ? clock(x.e) : "(length not recorded)"}`),
    ...(m.notes ? [`The cook's notes: ${m.notes}`] : [])].join("\n");
}

/** One of Claude's proposed changes in a line, for the history sent back with the next question. */
export function changeText(m, c) {
  const name = m.dishes[c.dish_id]?.name || c.name || "a dish";
  const what = {
    remove_dish: () => `remove ${name}`,
    serve_at: () => `serve at ${c.time}`,
    recipe: () => `change the recipe for ${name}: ${[...(c.recipe?.ingredients || []), ...(c.recipe?.method || [])].join("; ")}`,
    notes: () => {
      const forN = c.made_for ? `, with amounts for ${c.made_for}` : "";
      const notes = (c.notes || []).map((x) => [...(x.steps || []), ...(x.reminders ? [`reminders ${x.reminders.replaceAll("\n", ", ")}`] : [])].join(" / ")).join("; ");
      return `the cook's notes for ${name}${forN}: ${notes}`;
    },
    shopping: () => `add to the shopping list: ${(c.items || []).join(", ")}`,
    kitchen: () => {
      const kit = [c.cooks ? `${c.cooks} cooks` : "", ...(c.equipment || []).map((r) => `${r.name || r.kind} x${r.capacity}`)].filter(Boolean).join(", ");
      return `kitchen: ${kit}`;
    },
  }[c.type]?.() ?? dishChangeText(c);
  return `[Proposed, ${c.applied ? "applied" : "not applied"}: ${what}]`;
}

/** A proposed stage in a line, for changeText(). */
function proposedStageText(s) {
  const uses = s.uses === "none" ? "" : ` ${s.uses}`;
  const temp = s.temp_fan_c ? ` ${s.temp_fan_c}C` : "";
  return `${s.name} ${s.minutes} min${uses}${temp}`;
}

/** A proposed new or changed dish in a line, for changeText(). */
function dishChangeText(c) {
  const recipe = c.recipe?.ingredients?.length ? `; with a recipe: ${c.recipe.ingredients.join(", ")}` : "";
  return `${c.dish_id ? "change" : "add"} ${c.name} (ready_before ${c.ready_before}): ${(c.stages || []).map(proposedStageText).join(", ")}${recipe}`;
}
