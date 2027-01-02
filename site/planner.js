/* The scheduler. Pure functions, no DOM: the page and tests/planner.test.js both import this.
 *
 * Times are minutes since the epoch. A meal's dishes are chains of stages; every stage may need a
 * resource (oven shelves at a temperature, hob rings, ...) and may need a cook's hands.
 *
 * plan() works backwards from the serving time, placing each stage as late as it will go without
 * breaking a resource, then searches over the order in which dishes get first pick, keeping the
 * order with the least waiting around beyond what each stage allows. While cooking, finished and
 * running stages are fixed, nothing may start in the past, and if the rest no longer fits, the
 * serving time moves by the smallest amount found.
 *
 * Cooks are numbered from 1. Each hands-on stage is given to one of them, so who does what is part of
 * the plan and the same on every device.
 */

export const KINDS = {
  oven: { name: "Oven", unit: "shelf", units: "shelves", hot: true, capacity: 3, preheat: 15 },
  hob: { name: "Hob", unit: "ring", units: "rings", capacity: 4 },
  microwave: { name: "Microwave", unit: "space", units: "spaces", capacity: 1 },
  airfryer: { name: "Air fryer", unit: "drawer", units: "drawers", hot: true, capacity: 1, preheat: 3 },
  slowcooker: { name: "Slow cooker", unit: "pot", units: "pots", capacity: 1 },
  bbq: { name: "Barbecue", unit: "space", units: "spaces", capacity: 2 },
  other: { name: "Other", unit: "space", units: "spaces", capacity: 1 },
};

export const TOLERANCE = 10;     // a dish is fine this many degrees either side, unless it says otherwise
export const CHANGEOVER = 10;    // minutes for an oven to move between temperatures that can't be shared
const GRACE = 3;                 // minutes late before the cook is told the plan has slipped
export const BREATHER = 5;       // spare minutes left after a hands-on job that can wait, unless time is short
const IDLE_OFF = 45;             // an oven unused for longer than this is turned off and preheated again

export const DISH_UP = 10;       // minutes to get everything out and onto the table
export const NAG = 5;            // minutes between reminders about a step that's been missed
// Food Standards Agency: cool leftovers and refrigerate them "within one to two hours".
// https://www.gov.uk/government/publications/christmas-food-hygiene/christmas-food-hygiene (checked 2026-12-22)
export const LEFTOVERS = 90;
export const MAX_STAGE = 10080;  // a week: long enough to defrost the biggest turkey
const ALT_COST = 12;             // what using a stage's second choice of equipment has to be worth
const EVENING = ["17:00", "21:30"];
const MORNING = ["08:00", "11:00"];
const NIGHT = ["22:00", "07:00"];

export const toMin = (d) => Math.round(new Date(d).getTime() / 60000);
const midnight = (t, days = 0) => { const d = new Date(t * 60000); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + days); return toMin(d); };
/** "07:30" on the day starting at `day`, or null. */
const clockOn = (day, hm) => {
  const [, h, m] = /^(\d\d):(\d\d)$/.exec(hm || "") || [];
  if (h === undefined) return null;
  const d = new Date(day * 60000);
  d.setHours(Number(h), Number(m));
  return toMin(d);
};
const hhmm = (t) => { const d = new Date(t * 60000); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
/** A date as it's kept in `serveAt`, and as a date and time field wants it. */
export const localInput = (d) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const isHot = (r) => !!(r && KINDS[r.kind]?.hot);
export const inOrder = (map) =>
  Object.values(map || {}).sort((a, b) => (a.order || 0) - (b.order || 0) || (a.id < b.id ? -1 : 1));
/** What to set on the dial: stage temperatures are fan; a conventional oven needs 20 more. */
export const dial = (res, temp) => (res?.kind === "oven" &&res.fan === false ? temp + 20 : temp);

const cap = (r) => Math.max(0.5, Number(r.capacity) || 1);
const minutes = (st) => Math.max(1, Math.round(Number(st.min) || 1));
/** A stage as it was planned or started: with its second choice of equipment (`alt`), if that's what it's in. */
export const asPlaced = (st, it) => (it?.alt && st.alt ? { ...st, ...st.alt } : st);
const leadOf = (d) => Number(d.readyBefore) || 0;
/** Minutes before serving that a dish should be finished by. Food for the table is ready before dishing up starts, except
 *  what goes straight from the oven to it (`serveLast`). */
export const aimOf = (d, dishUp) => { const lead = leadOf(d); return lead < 0 || d.serveLast ? lead : Math.max(lead, dishUp); };
const tolerance = (st) => (st.tol === undefined || st.tol === null || st.tol === "" ? TOLERANCE : Math.max(0, Number(st.tol) || 0));

export const cookCount = (meal) => Math.max(1, Math.round(Number(meal.cooks) || 1));
export const cookName = (meal, k) => meal.names?.[k] || `Cook ${k}`;
/** The cooks who may do a stage. `who` is "" for anyone, "2" for only cook 2, "-2" for anyone but cook 2. */
export function cooksFor(st, cooks) {
  const all = Array.from({ length: cooks }, (_, k) => k + 1);
  const who = Number(st.who) || 0;
  if (who > 0 && who <= cooks) return [who];
  const rest = all.filter((k) => k !== -who);
  return rest.length ? rest : all;
}

/** When cooks aren't free, on the day of the meal: [{id, s, e, who, name}]. `who` is "" when it's everyone.
 *  `early` marks the time before the first hands-on job is allowed. */
export function busyTimes(meal) {
  const day = midnight(toMin(meal.serveAt));
  const out = [];
  const early = clockOn(day, meal.notBefore);
  if (early > day) out.push({ id: "early", s: day, e: early, who: "", name: `before ${meal.notBefore}`, early: true });
  for (const b of inOrder(meal.busy)) {
    const [s, e] = [clockOn(day, b.from), clockOn(day, b.to)];
    if (s === null || e === null || e <= s || Number(b.who) > cookCount(meal)) continue;
    out.push({ id: b.id, s, e, who: b.who || "", name: b.name || "busy" });
  }
  return out.sort((a, b) => a.s - b.s);
}

/** The nights before a meal, when nobody gets up to move a turkey: for jobs marked `awake`. */
function nights(day) {
  return Array.from({ length: 9 }, (_, k) => ({ s: clockOn(midnight(day, k - 9), NIGHT[0]), e: clockOn(midnight(day, k - 8), NIGHT[1]), who: "" }));
}

/** The parts of those times when there's nobody in the kitchen at all: [{s, e, by}], `by` being one of the reasons. */
function awayTimes(windows, cooks) {
  const edges = [...new Set(windows.flatMap((b) => [b.s, b.e]))].sort((a, b) => a - b);
  const out = [];
  for (let k = 0; k + 1 < edges.length; k++) {
    const on = windows.filter((b) => b.s <= edges[k] && b.e >= edges[k + 1]);
    if (!Array.from({ length: cooks }, (_, j) => String(j + 1)).every((j) => on.some((b) => !b.who || b.who === j))) continue;
    if (out.length && out.at(-1).e === edges[k]) out.at(-1).e = edges[k + 1];
    else out.push({ s: edges[k], e: edges[k + 1], by: on[0] });
  }
  return out;
}

/** The window a stage has been asked to be done in, or null: {from, by, exact}. "at" is `aheadAt` ("09:15"), `aheadDays`
 *  days before the meal, so it still makes sense when the meal is copied to another date. */
export function pinOf(meal, st) {
  const day = midnight(toMin(meal.serveAt));
  if (st.ahead === "eve") return { from: clockOn(midnight(day, -1), EVENING[0]), by: clockOn(midnight(day, -1), EVENING[1]) };
  if (st.ahead === "morning") return { from: clockOn(day, MORNING[0]), by: clockOn(day, MORNING[1]) };
  const at = st.ahead === "at" ? clockOn(midnight(day, -(Number(st.aheadDays) || 0)), st.aheadAt) : null;
  return at === null ? null : { from: at, by: at + minutes(st), exact: true };
}

/** Jobs that could move to the evening before: what they make keeps for a day or more. [{d, st}] */
export function couldGoAhead(meal) {
  return inOrder(meal.dishes).flatMap((d) => d.stages.map((st, i) => {
    let k = i;       // resting and cooling follow straight on, so it's how long the last of those keeps that counts
    while (d.stages[k + 1] && !d.stages[k + 1].hands && !d.stages[k + 1].uses) k++;
    return (st.hands || st.uses) && !st.ahead && !st.awake && (Number(d.readyBefore) || 0) < 1440 && Number(d.stages[k].maxWait) >= 1440 ? { d, st } : null;
  })).filter(Boolean);
}

/** Short hash of a value, for noticing that something has changed. Not for security. */
function hash(value) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const ch of JSON.stringify(value)) {
    const c = ch.codePointAt(0);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** What's been tapped so far: while cooking, when that was stopped for now, or jobs ticked off before it started. */
export const tapsOf = (meal) => (meal.live || meal.paused)?.stages || meal.early || {};

/** What a schedule is worked out from. A schedule whose `of` differs doesn't include a recent change.
 *  Names, notes and head counts aren't here: they don't move anything. */
export function stampOf(meal) {
  const num = (v) => Number(v) || 0;
  // Things most meals don't have are only added when they're there. The number changes when the scheduler's rules do, so
  // that plans made by the old ones are worked out again.
  const extra = (st) => [...(st.awake ? ["awake"] : []), ...(st.alt ? [[st.alt.uses, num(st.alt.min), num(st.alt.temp), num(st.alt.space)]] : []),
    // They say where nobody's free for one, and never move a time: so not while cooking, when it would look as if the plan had to be adjusted.
    ...(st.once?.length && !meal.live ? [["once", ...st.once.map((x) => num(x.at))]] : [])];
  const before = meal.live ? {} : tapsOf(meal);
  return hash([
    2, meal.serveAt, cookCount(meal), num(meal.breather ?? BREATHER), num(meal.dishUp ?? DISH_UP), meal.notBefore || "",
    inOrder(meal.busy).map((b) => [b.from, b.to, b.who || ""]),
    inOrder(meal.resources).map((r) => [r.id, r.kind, num(r.capacity), num(r.preheat ?? KINDS[r.kind]?.preheat)]),
    inOrder(meal.dishes).map((d) => [d.id, num(d.readyBefore), d.stages.map((st) => [
      st.id, minutes(st), !!st.hands, st.uses || "", num(st.space), num(st.temp), tolerance(st), num(st.maxWait), st.after || "",
      st.ahead || "", st.ahead === "at" ? [num(st.aheadDays), st.aheadAt] : "", st.who || "", num(st.every), ...extra(st)]), ...(d.serveLast ? ["last"] : [])]),
    ...(meal.asap && !meal.live ? [["asap", num(meal.asap)]] : []),
    ...(Object.keys(before).length ? [Object.entries(before).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, t]) => [k, num(t.s), t.e === undefined ? "" : num(t.e), num(t.ext), t.res || "", !!t.alt])] : []),
  ]);
}

/** The same for a live meal's alerts: they also depend on names, notes and what's been tapped. */
export function alertStamp(meal) {
  const sorted = (o) => Object.entries(o || {}).sort(([a], [b]) => (a < b ? -1 : 1));
  return hash([
    meal.schedule?.serve, sorted(meal.schedule?.items).map(([k, it]) => [k, it.s, it.e, it.res, it.cook]), meal.nag ?? NAG, sorted(meal.names), cookCount(meal),
    inOrder(meal.resources).map((r) => [r.id, r.name, r.fan, r.preheat, r.capacity]),
    inOrder(meal.dishes).map((d) => [d.id, d.name, d.lib, d.stages.map((st) => [st.id, st.name, st.note, st.everyText, st.every, st.min, st.temp, st.check, st.alt, ...(st.once?.length ? [st.once] : [])])]),
    ...(meal.live ? [] : ["planned", meal.name, meal.quiet, sorted(tapsOf(meal)), ...(meal.asap ? ["asap"] : [])]), sorted(meal.live?.stages), sorted(meal.live?.dials), sorted(meal.live?.timers), meal.live?.served,
  ]);
}

export function resourcesFor(meal, st) {
  const all = inOrder(meal.resources);
  if (!st?.uses) return [];
  if (st.uses.startsWith("res:")) return all.filter((r) => "res:" + r.id === st.uses);
  return all.filter((r) => r.kind === st.uses);
}

/* ---------- what has happened so far ---------- */

/** state (waiting | running | done) and times of every stage in a live meal at `now` (fractional minutes).
 *  Waiting stages have no times. A stage that needs neither hands nor equipment (resting, cooling)
 *  starts by itself when the one before it finishes, and ends by itself. */
export function liveStages(meal, now) {
  const out = {};
  const taps = tapsOf(meal);
  for (const d of inOrder(meal.dishes)) {
    let prev = null;
    d.stages.forEach((st, i) => {
      const t = taps[st.id];
      const len = minutes(asPlaced(st, t)) + (t?.ext || 0);
      const self = !st.hands && !st.uses;
      let v = { state: "waiting" };
      if (t?.s != null) {
        v = t.e != null ? { state: "done", s: t.s, e: t.e } : { state: "running", s: t.s, e: t.s + len };
      } else if (self && i > 0 && prev.state === "done") {
        v = { state: "running", s: prev.e, e: prev.e + len, auto: true };
      }
      if (v.state === "running" && self && v.e <= now) v.state = "done";
      out[st.id] = v;
      prev = v;
    });
  }
  return out;
}

/* ---------- the scheduler ---------- */

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cost of `gap` minutes of waiting where `allowed` is fine: gentle inside the allowance, steep beyond. */
function waitCost(gap, allowed) {
  if (gap <= 0) return 0;
  const inside = Math.min(gap, allowed) * 0.4 * (30 / (allowed + 30));
  return gap > allowed ? inside + 15 + (gap - allowed) * 2 : inside;
}

/** What a stage takes, with its first choice of equipment or its second (`alt`). */
const modeOf = (meal, x, alt) => ({ alt, options: resourcesFor(meal, x), dur: minutes(x), want: x.uses ? Math.max(0.5, Number(x.space) || 1) : 0, temp: Number(x.temp) || 0 });
const biggest = (mode) => Math.max(...mode.options.map(cap));
const holds = (mode) => mode.options.length && mode.want <= biggest(mode);

/** What a stage is planned with, and its `modes` if there are two it could be: {only, modes}. */
function equipmentFor(meal, st) {
  const [first, other] = [modeOf(meal, st, false), st.uses && st.alt?.uses ? modeOf(meal, { ...st, ...st.alt }, true) : null];
  if (!other || !holds(other)) return { only: first, modes: null };
  // With nothing here it can use, or nothing big enough, its second choice is the only one.
  return holds(first) ? { only: first, modes: [first, other] } : { only: other, modes: null };
}

/** When a stage was or will be happening, if it's been started: null if it's waiting. */
function fixedAt(v, now) {
  if (v.state === "done") return { s: Math.floor(v.s), e: Math.max(Math.ceil(v.e), Math.floor(v.s) + 1), done: true };
  return v.state === "running" ? { s: Math.floor(v.s), e: Math.ceil(Math.max(v.e, now)) } : null;
}

/** Fix what's done or running where it is. What's still waiting keeps the equipment and the cook it has, if it can. */
function applyLive(n, v, meal, now, cooks) {
  n.fixed = fixedAt(v, now);
  const [tap, was] = [tapsOf(meal)[n.st.id], meal.schedule?.items?.[n.st.id]];
  if (n.modes && (tap || was)?.alt) Object.assign(n, n.modes[1]);
  if (n.fixed && tap) n.modes = null;
  if (n.fixed) n.fixed.res = tap?.res || was?.res || n.options[0]?.id || "";
  if (n.hands) n.cook = [tap?.cook, was?.cook].find((k) => k >= 1 && k <= cooks) || 0;
}

/** "Can't start until <a stage of another dish> has finished", ignoring any that would go in a circle. */
function linkDishes(nodes, byId) {
  const reaches = (a, b, seen = new Set()) => a === b || (!seen.has(a) && (seen.add(a), a.succ.some((x) => reaches(x, b, seen))));
  for (const n of nodes) {
    const before = n.st.after && byId[n.st.after];
    if (before && before.d !== n.d && !reaches(n, before)) { before.succ.push(n); n.waitsFor = before; }
  }
}

function build(meal, now, live, dishUp) {
  const cooks = cookCount(meal);
  const nodes = [];
  const byId = {};
  const missing = [];
  const tooBig = [];
  for (const d of inOrder(meal.dishes)) {
    let prev = null;
    const lead = leadOf(d);
    d.stages.forEach((st, i) => {
      const { only, modes } = equipmentFor(meal, st);
      if (st.uses && !only.options.length) missing.push({ d, st });
      if (only.options.length && only.want > biggest(only)) tooBig.push({ d, st, want: only.want, max: biggest(only) });
      const n = {
        st, d, i, hands: !!st.hands, ...only, modes, tol: tolerance(st),
        self: !st.hands && !st.uses && i > 0,
        cooks: st.hands ? cooksFor(st, cooks) : [], cook: 0,
        atMeal: lead >= 0 && lead < dishUp && !d.serveLast,      // has to be ready before dishing up starts
        pin: st.hands || st.uses ? pinOf(meal, st) : null,
        wait: Math.max(0, Number(st.maxWait) || 0), last: i === d.stages.length - 1, next: null, succ: [], fixed: null,
      };
      if (live) applyLive(n, live[st.id], meal, now, cooks);
      if (prev) { prev.next = n; n.prev = prev; prev.succ.push(n); }
      nodes.push(n);
      byId[st.id] = n;
      prev = n;
    });
  }
  linkDishes(nodes, byId);
  return { nodes, missing, tooBig };
}

const compatible = (a, b) => !a.temp || !b.temp || Math.abs(a.temp - b.temp) <= a.tol + b.tol;

/** Peak of `size` over the placed items overlapping [s, e). */
function peak(placed, s, e, size) {
  let most = 0;
  for (const a of placed) {
    if (a.s >= e || a.e <= s) continue;
    const at = Math.max(a.s, s);
    let sum = 0;
    for (const b of placed) if (b.s <= at && b.e > at) sum += size(b);
    if (sum > most) most = sum;
  }
  return most;
}

/** A plan being filled in. `at` is where each stage has been put, `byRes` what's in each piece of equipment, `lanes` what each
 *  cook is doing (cooks count from 1) and `load` how many minutes of it. */
function newBoard(model, ctx) {
  const lanes = Array.from({ length: ctx.cooks + 1 }, () => []);
  return { model, ctx, at: new Map(), byRes: {}, lanes, load: lanes.map(() => 0) };
}

function put({ at, byRes, lanes, load }, n, s, e, res, cook) {
  const it = { n, s, e, res: res?.id || (typeof res === "string" ? res : ""), want: n.want, temp: n.temp, tol: n.tol, alt: n.alt, cook: cook || 0 };
  at.set(n, it);
  if (it.res) {
    byRes[it.res] ||= [];
    byRes[it.res].push(it);
  }
  if (n.hands) { lanes[it.cook].push(it); load[it.cook] += e - s; }
}

// A joint that starts hot and is turned down stays in: only other food has to wait for the oven to change. A busy time or
// dishing up (no `a.n`) is in the cook's way, not the oven's.
const clash = (a, n, hot) => (hot && a.n && a.n.next !== n && n.next !== a.n && !compatible(a, n) ? CHANGEOVER : 0);
const overlaps = (a, s, e) => a.s < e && a.e > s;
const wantOf = (a) => a.want;
const floorOf = (ctx, n, res) => (ctx.ready ? ctx.ready(n, res) : -Infinity);

/** Where a stage could go, starting with where the next one is: a joint isn't moved between ovens for nothing. */
function places(board, n) {
  const then = n.temp && n.next && board.at.get(n.next)?.res;
  if (!n.options.length) return [null];
  return then ? [...n.options].sort((a, b) => (b.id === then) - (a.id === then)) : n.options;
}

// Dishing up is a job for cook 1. Food for the meal is finished before it by its target, so it only gets in the way of the rest.
const blocks = (ctx, n, windows) => [...(windows ? ctx.windows : []), ...(windows && n.st.awake ? ctx.nights : []), ...(ctx.dishing && !n.atMeal ? [ctx.dishing] : [])];

/** The cook to give a job to: whoever had it before, then whoever's on this dish, then the least busy. 0 if nobody's free. */
function pick({ model, ctx, at, lanes, load }, n, s, e, windows) {
  const stop = blocks(ctx, n, windows);
  const free = n.cooks.filter((k) => !lanes[k].some((a) => overlaps(a, s, e)) && !stop.some((b) => (!b.who || Number(b.who) === k) && overlaps(b, s, e)));
  if (free.length < 2) return free[0] || 0;
  if (free.includes(n.cook)) return n.cook;
  const mate = model.nodes.find((x) => x.d === n.d && x.hands && at.has(x) && free.includes(at.get(x).cook));
  return mate ? at.get(mate).cook : free.reduce((a, b) => (load[b] < load[a] ? b : a));
}

/* `how` is {windows, spare}: whether to keep to the times when cooks are free, and how many minutes to leave after a job. */
const ANY_TIME = { windows: false, spare: 0 };

/** null if it doesn't fit, otherwise the cook (0 when it needs none). */
function fits(board, n, s, res, { windows, spare }) {
  const e = s + n.dur;
  const cook = n.hands ? pick(board, n, s, e + spare, windows) : 0;
  if (n.hands && !cook) return null;
  // Cooking looks after itself, but somebody has to put it in and take it out.
  if (windows && res && !n.hands && board.ctx.away.some((a) => (a.s < s && a.e > s) || (a.s < e && a.e > e))) return null;
  if (!res) return cook;
  const placed = board.byRes[res.id] || [];
  const hot = isHot(res);
  for (const a of placed) {
    const pad = clash(a, n, hot);
    if (pad && a.s < e + pad && a.e > s - pad) return null;
  }
  return peak(placed, s, e, wantOf) + Math.min(n.want, cap(res)) <= cap(res) + 1e-9 ? cook : null;
}

/** Everything a stage might have to be fitted around. */
const near = ({ ctx, byRes, lanes }, n, res, windows) => [...(res ? byRes[res.id] || [] : []), ...(n.hands ? [...lanes.flat(), ...blocks(ctx, n, windows)] : [])];

/** When a stage could end, by `limit` and clear of what's near it, latest first. */
function endsBy(board, n, res, limit, { windows, spare }) {
  const hot = isHot(res);
  const ends = [limit - spare];
  const add = (t, by) => { if (t < by) ends.push(t); };
  for (const a of near(board, n, res, windows)) {
    add(a.s, limit - spare);
    add(a.s - clash(a, n, hot), limit - spare);
    add(a.s - spare, limit - spare);
  }
  if (windows && res && !n.hands) for (const a of board.ctx.away) {
    add(a.s, limit);
    add(a.s + n.dur, limit);
  }
  return ends.sort((a, b) => b - a);
}

/** The latest start in `res` that ends by `limit`, or `best` if that isn't any later. */
function latestIn(board, n, res, limit, how, best) {
  const { ctx } = board;
  let floor = floorOf(ctx, n, res);
  if (how.windows && n.hands && limit > ctx.day) floor = Math.max(floor, ctx.early);
  for (const e of endsBy(board, n, res, limit, how)) {
    const s = e - n.dur;
    if (s < floor || (best && s <= best.s)) break;
    const cook = fits(board, n, s, res, how);
    if (cook !== null) return { s, res, cook };
  }
  return best;
}

/** The latest start that ends by `limit`, or null. */
function latest(board, n, limit, how) {
  let best = null;
  for (const res of places(board, n)) best = latestIn(board, n, res, limit, how, best);
  return best;
}

/** Ahead of time if that's been asked for and is still possible; then around the busy times; then, rather than move dinner,
 *  through them. null if it doesn't fit before its limit without starting too early. */
function spotBy(board, n, limit) {
  const { ctx } = board;
  const how = { windows: true, spare: n.hands && n.wait >= 30 ? ctx.breather : 0 };
  let best = null;
  if (n.pin) best = latest(board, n, Math.min(limit, n.pin.by), n.pin.exact ? ANY_TIME : how);
  best ||= latest(board, n, limit, how);
  if (!best && (ctx.windows.length || n.st.awake || ctx.early > -Infinity)) best = latest(board, n, limit, { windows: false, spare: how.spare });
  return best;
}

/** The first start in `res` that fits, or null. */
function firstIn(board, n, res) {
  const hot = isHot(res);
  const floor = floorOf(board.ctx, n, res);
  const starts = [floor];
  for (const a of near(board, n, res, false)) for (const t of [a.e, a.e + clash(a, n, hot)]) if (t > floor) starts.push(t);
  starts.sort((a, b) => a - b);
  for (const s of starts) {
    const cook = fits(board, n, s, res, ANY_TIME);
    if (cook !== null) return { s, res, cook };
  }
  return null;
}

/** The first gap there is, however late. */
function firstGap(board, n) {
  let best = null;
  for (const res of places(board, n)) {
    const found = firstIn(board, n, res);
    if (found && (!best || found.s < best.s)) best = found;
  }
  return best || { s: floorOf(board.ctx, n, n.options[0]), res: n.options[0], cook: n.cooks[0] };
}

/** The stage to place next: of those with nothing after them still to place, the one with first pick. */
function nextUp(waiting, { at }, left, pri) {
  let n = null;
  for (const x of waiting) if (!at.has(x) && left.get(x) === 0 && (!n || pri.get(x) > pri.get(n))) n = x;
  return n;
}

/** When a stage has to be finished by. */
function limitOf({ ctx, at }, n) {
  let limit = n.last ? ctx.targets.get(n.d) : Infinity;
  // What's been started already can't be waited for: whatever should have come before it just has to be done in time.
  for (const x of n.succ) if (at.has(x) && !x.fixed) limit = Math.min(limit, at.get(x).s);
  return limit === Infinity ? ctx.targets.get(n.d) : limit;
}

/** Resting and cooling start the moment the stage before ends, so any slack comes after them. */
function closeGaps({ model, at }) {
  for (const n of model.nodes) {
    if (!n.next?.self || n.next.fixed || n.next.waitsFor) continue;
    const it = at.get(n.next);
    const e = at.get(n)?.e;
    if (it && e < it.s) { it.s = e; it.e = e + n.next.dur; }
  }
}

/** Place every stage, latest first. `ctx`: targets (when each dish is due), ready (the floor, when nothing may
 *  start in the past), cooks, breather, windows and away (when cooks aren't free) and dishing (the dishing-up block). */
function decode(model, pri, ctx) {
  const board = newBoard(model, ctx);
  for (const n of model.nodes) if (n.fixed) put(board, n, n.fixed.s, n.fixed.e, n.fixed.res, n.hands ? n.cook || n.cooks[0] : 0);
  const waiting = model.nodes.filter((n) => !n.fixed);
  const left = new Map(waiting.map((n) => [n, n.succ.filter((x) => !x.fixed).length]));
  const short = new Map();   // node -> minutes it runs past where it needed to be
  for (let n = nextUp(waiting, board, left, pri); n; n = nextUp(waiting, board, left, pri)) {
    const limit = limitOf(board, n);
    let spot = spotBy(board, n, limit);
    if (!spot) {
      spot = firstGap(board, n);
      short.set(n, Math.max(0, spot.s + n.dur - limit));
    }
    put(board, n, spot.s, spot.s + n.dur, spot.res, spot.cook);
    for (const x of model.nodes) if (left.has(x) && x.succ.includes(n)) left.set(x, left.get(x) - 1);
  }
  closeGaps(board);
  return { at: board.at, short };
}

/** Cost of a stage having moved from where the plan already had it. */
const moveCost = (n, it, was) => (was ? Math.min(30, Math.abs(it.s - was.s)) * 0.05 : 0);

/** Cost of how long food waits after a stage, for the next one (`then`) or to be served. */
function costAfter(n, it, then, { targets, lag }) {
  if (n.last) return waitCost(targets.get(n.d) + lag.get(n.d) - it.e, Math.max(n.wait, lag.get(n.d)));
  return then ? waitCost(then.s - it.e, n.wait) : 0;
}
/** Whether food is moved from one oven to another between two stages. */
const changesOven = (n, it, then) => then && n.temp && n.next.temp && it.res && then.res && it.res !== then.res;

function costOf(model, res, ctx, prefer) {
  let cost = 0;
  let first = Infinity;
  let end = -Infinity;
  for (const n of model.nodes) {
    const it = res.at.get(n);
    if (!it) continue;
    end = Math.max(end, it.e);
    if (n.fixed) continue;
    first = Math.min(first, it.s);
    cost += moveCost(n, it, prefer?.[n.st.id]);
  }
  for (const n of model.nodes) {
    const it = res.at.get(n);
    if (!it || (n.fixed?.done && n.last)) continue;
    const then = res.at.get(n.next);
    cost += costAfter(n, it, then, ctx);
    if (changesOven(n, it, then)) cost += 10;
  }
  for (const v of res.short.values()) cost += 200 + v * 40;
  if (first < Infinity) cost += (end - first) * 0.002;
  return cost;
}

/** The orders to try first: what a stage's dish scores, by how little it can wait, its time in the oven, its length and its place in the meal. */
function firstOrders(model, dishes, nodesOf) {
  const ofDish = (f) => {
    const v = new Map(dishes.map((d) => [d, f(d)]));
    return new Map(model.nodes.map((n) => [n, v.get(n.d)]));
  };
  const slack = (d) => nodesOf.get(d).reduce((a, n) => a + Math.min(n.wait, 240), 0);
  const ovenTime = (d) => nodesOf.get(d).reduce((a, n) => a + (n.temp ? n.dur * n.want : 0), 0);
  const length = (d) => nodesOf.get(d).reduce((a, n) => a + n.dur, 0);
  const norm = (f) => { const top = Math.max(1, ...dishes.map((d) => f(d))); return (d) => f(d) / top; };
  return [
    ofDish((d) => 1 - norm(slack)(d)), ofDish(norm(ovenTime)), ofDish((d) => 1 - norm(ovenTime)(d)),
    ofDish(norm(length)), ofDish((d) => 1 - dishes.indexOf(d) / dishes.length),
  ];
}

/** The set with `n` added, or taken out if it was there. */
function swap(set, n) {
  const s = new Set(set);
  if (!s.delete(n)) s.add(n);
  return s;
}

/** An order with one stage, or all of its dish, moved to somewhere else in it. */
function nudgeOrder(order, free, nodesOf, rand) {
  const next = new Map(order);
  const n = free[Math.floor(rand() * free.length)];
  const p = rand() * 1.2 - 0.1;
  if (rand() < 0.6) for (const x of nodesOf.get(n.d)) next.set(x, p);
  else next.set(n, p);
  return next;
}

function search(model, ctx, rounds, prefer) {
  const dishes = [...new Set(model.nodes.map((n) => n.d))];
  const nodesOf = new Map(dishes.map((d) => [d, model.nodes.filter((n) => n.d === d)]));
  const starts = firstOrders(model, dishes, nodesOf);
  if (prefer) starts.unshift(new Map(model.nodes.map((n) => [n, prefer[n.st.id] ? prefer[n.st.id].e / 1e8 : 0])));
  let best = null;
  // Stages with a second choice of equipment. `others` is the ones using it; changing what a plan already says costs something.
  const choices = model.nodes.filter((n) => n.modes && !n.fixed);
  const before = new Set(choices.filter((n) => prefer?.[n.st.id]?.alt));
  let using = null;
  const use = (others) => {
    if (others === using) return;
    using = others;
    for (const n of choices) Object.assign(n, n.modes[others.has(n) ? 1 : 0]);
    if (choices.length) ctx.refresh?.();
  };
  const attempt = (pri, others) => {
    use(others);
    const res = decode(model, pri, ctx);
    const cost = costOf(model, res, ctx, prefer) + ALT_COST * choices.filter((n) => others.has(n) !== before.has(n)).length;
    if (!best || cost < best.cost - 1e-9) { best = { pri, others, res, cost }; return true; }
    return cost <= best.cost + 1e-9;
  };
  starts.forEach((pri) => attempt(pri, before));
  for (const n of choices) if (best.cost > ALT_COST) attempt(best.pri, swap(best.others, n));
  const free = model.nodes.filter((n) => !n.fixed);
  if (!free.length) return best;
  const rand = rng(7);
  let { pri: order, others: chosen } = best;
  for (let k = 0; k < rounds && best.cost > 0.5; k++) {
    const next = nudgeOrder(order, free, nodesOf, rand);
    const which = choices.length && rand() < 0.25 ? swap(chosen, choices[Math.floor(rand() * choices.length)]) : chosen;
    if (attempt(next, which)) { order = next; chosen = which; }
  }
  return best;
}

/** Schedule a meal. In a live meal pass {now}: what's done or running stays put and nothing starts before now.
 *  {from} gives the same "nothing before" rule to a meal that isn't being cooked yet. One that's to be as soon as possible
 *  has it in `asap`, the minute it was worked out from, so that the plan is the same on every device.
 *  Returns { of, target, serve, dishUp, late, items: {stageId: {s, e, res, cook}}, issues: [{kind, dish, stage, text}] }. */
export function plan(meal, opts = {}) {
  const breather = Math.max(0, Number(meal.breather ?? BREATHER) || 0);
  const p = solve(meal, opts, breather);
  const slip = (x) => x.serve - x.target + Object.values(x.late).reduce((a, b) => a + b, 0);
  if (!breather || !slip(p)) return p;
  // Running late: see whether giving up the breathing space gets it back.
  const q = solve(meal, opts, 0);
  return slip(q) < slip(p) ? q : p;
}

/** When stages can start, if nothing may before `floorAt`: {ready, refresh}. An oven that's off can't cook anything until it
 *  has heated up. `dials` is what the cook has said they're set to. `refresh` is for when a stage's equipment has changed. */
function floorsFrom(model, floorAt, dials) {
  // It's hot if the cook has said so, or if something's in it, at a temperature this stage can use.
  const warm = (n, res) => {
    // It's been in there at another temperature: the dial is turned and it stays in.
    if (n.prev?.fixed?.res === res.id && n.prev.temp && n.prev.fixed.e >= floorAt - 15) return true;
    const set = dials?.[res.id]?.t;
    if (set) return Math.abs(set - n.temp) <= n.tol;
    return model.nodes.some((x) => x.fixed && !x.fixed.done && x.temp && x.fixed.res === res.id && compatible(x, n));
  };
  const hotAt = (n, res) => (isHot(res) && n.temp && !warm(n, res) ? floorAt + (Number(res.preheat ?? KINDS[res.kind].preheat) || 0) : floorAt);
  const earliest = new Map();
  // nodes are in dish order, so a dish's earlier stages are always worked out first
  const visit = (n) => {
    if (earliest.has(n)) return earliest.get(n);
    earliest.set(n, floorAt);
    let t = n.options.length ? Math.min(...n.options.map((r) => hotAt(n, r))) : floorAt;
    for (const p of [n.prev, n.waitsFor]) if (p) t = Math.max(t, p.fixed ? p.fixed.e : visit(p) + p.dur);
    earliest.set(n, t);
    return t;
  };
  const refresh = () => { earliest.clear(); model.nodes.forEach(visit); };
  refresh();
  return { ready: (n, res) => Math.max(earliest.get(n), res ? hotAt(n, res) : floorAt), refresh };
}

/** Make time for what's too late: a dish due before the meal may slip as far as the meal itself, a pudding may slip on its
 *  own, and otherwise the whole meal moves. Changes `late`, and returns how far the meal moves, or null if nothing needs to. */
function giveWay(short, late, room) {
  const need = new Map();
  for (const [n, v] of short) need.set(n.d, Math.max(need.get(n.d) || 0, v));
  let push = 0;
  for (const [d, v] of need) {
    const own = Math.min(Math.max(0, room(d) - late.get(d)), v);
    late.set(d, late.get(d) + own);
    push = Math.max(push, v - own);
  }
  if (!push && ![...need.values()].some((v) => v > 0)) return null;
  // The whole meal moving gives back what a dish has slipped on its own.
  for (const [d, v] of late) late.set(d, Math.max(0, v - push));
  return push;
}

/** A plan's stages as they're kept in the schedule. */
function itemsOf(model, at) {
  const items = {};
  for (const n of model.nodes) {
    const it = at.get(n);
    if (it) items[n.st.id] = { s: it.s, e: it.e, res: it.res, ...(n.hands ? { cook: it.cook } : {}), ...(it.alt ? { alt: true } : {}) };
  }
  return items;
}

/** What's happened so far, for solve(): null if nothing has. */
function stagesSoFar(meal, cooking, now) {
  if (cooking) return liveStages(meal, now);
  // Before cooking starts, what's been ticked off already is fixed too. It doesn't depend on the time, so neither does the plan.
  return !meal.live && Object.keys(tapsOf(meal)).length ? liveStages(meal, -Infinity) : null;
}

/** Minutes to set aside for dishing up: none once dinner's been served. */
const dishUpTime = (meal, cooking) => (cooking && meal.live.served ? 0 : Math.max(0, Math.round(Number(meal.dishUp ?? DISH_UP) || 0)));

/** Whether it's a dish's last stage, and under way. */
const isFinishing = (n) => n.last && n.fixed && !n.fixed.done;

/** The soonest anything may start: now while cooking, else `from`, else the meal's "as soon as possible" before cooking. */
function startFloor(meal, cooking, now, from) {
  if (cooking) return Math.floor(now);
  if (from !== null && from !== undefined) return from;
  return meal.live ? null : Number(meal.asap) || null;
}

function solve(meal, { now = null, from = null, rounds = 400 }, breather) {
  const cooking = !!meal.live && now !== null;
  const floorAt = startFloor(meal, cooking, now, from);
  const wanted = dishUpTime(meal, cooking);
  const model = build(meal, cooking ? now : -Infinity, stagesSoFar(meal, cooking, now), wanted);
  const dishUp = model.nodes.some((n) => n.atMeal) ? wanted : 0;
  const cooks = cookCount(meal);
  const target = toMin(meal.serveAt);
  const prefer = cooking ? meal.schedule?.items : null;
  const all = busyTimes(meal);
  const windows = all.filter((b) => !b.early);
  const early = all.find((b) => b.early);
  const dials = cooking ? meal.live.dials : null;
  const floors = floorAt === null ? null : floorsFrom(model, floorAt, dials);

  const dishes = [...new Set(model.nodes.map((n) => n.d))];
  const aimAt = (d) => aimOf(d, dishUp);
  const lag = new Map(dishes.map((d) => [d, aimAt(d) - leadOf(d)]));             // and how long it then waits to be served
  let serve = target;
  const late = new Map(dishes.map((d) => [d, 0]));
  const aim = () => ({
    targets: new Map(dishes.map((d) => [d, serve - aimAt(d) + late.get(d)])), lag, ready: floors?.ready, refresh: floors?.refresh, cooks, breather, windows, nights: nights(midnight(target)), away: awayTimes(windows, cooks),
    dishing: dishUp ? { s: serve - dishUp, e: serve, who: "1" } : null,
    day: midnight(target), early: early ? early.e : -Infinity,
  });
  // What's already cooking can't be moved, so a dish whose last stage will finish too late moves what it's wanted for.
  const room = (d) => (leadOf(d) < 0 ? Infinity : Math.max(0, leadOf(d) - dishUp));     // how far it may slip on its own
  const over = new Map(model.nodes.filter((n) => isFinishing(n) && !(meal.live?.served && leadOf(n.d) >= 0))
    .map((n) => [n.d, n.fixed.e - (target - aimAt(n.d))]).filter(([, v]) => v > GRACE));
  const overrun = Math.max(0, ...[...over].map(([d, v]) => v - room(d)));
  serve += overrun;
  for (const [d, v] of over) late.set(d, Math.max(0, v - overrun));

  let ctx = aim();
  let best = search(model, ctx, rounds, prefer);
  for (let k = 0; best?.res.short.size && k < 25; k++) {
    const push = giveWay(best.res.short, late, room);
    if (push === null) break;
    serve += push;
    ctx = aim();
    best = search(model, ctx, Math.min(rounds, 120), prefer);
  }

  const items = best ? itemsOf(model, best.res.at) : {};
  const issues = best ? compromises(model, best.res.at, { ...ctx, all, late, live: cooking }) : [];
  return { of: stampOf(meal), target, serve, dishUp, late: Object.fromEntries([...late].filter(([, v]) => v).map(([d, v]) => [d.id, v])), items, issues };
}

/** The soonest a meal could be served if nothing starts before `from`, in minutes. Nothing is given up for it but breathing space:
 *  a starter keeps its place before the meal, and a pudding that needs longer comes after it. In a live meal `from` is now. */
export function soonest(meal, from) {
  const floor = Math.floor(from);
  const at = (when) => plan({ ...meal, serveAt: when * 60000 }, meal.live ? { now: from } : { from: floor });
  // How late it would all be for `when`. A dish for before the meal that's late would hold the meal up too.
  const wait = (got) => got.serve - got.target + Math.max(0, ...inOrder(meal.dishes).filter((d) => leadOf(d) >= 0).map((d) => got.late[d.id] || 0));
  let t = floor, p = at(t);
  for (let k = 0; k < 8 && wait(p); k++) { t += wait(p); p = at(t); }
  // That can be later than it need be: everything was late, and the order was found for that. So see what less time does.
  const sooner = (by) => { const q = t - by > floor && at(t - by); return q && !wait(q) && q.issues.length <= p.issues.length ? q : null; };
  for (const by of [30, 15, 10, 5]) for (let q = sooner(by); q; q = sooner(by)) { t -= by; p = q; }
  return Math.max(t, floor + p.dishUp);
}

/* What a plan couldn't do as asked, a kind at a time, for compromises(). `add(kind, d, st, text, more)` reports one. */

function kitIssues({ missing, tooBig }, add) {
  for (const { d, st } of missing) {
    const kind = KINDS[st.uses]?.name.toLowerCase();
    add("kit", d, st, `needs ${kind ? "a kitchen item of type " + kind : "equipment that's been removed"}. It's been timed as if there's room.`);
  }
  for (const { d, st, want, max } of tooBig) add("kit", d, st, `needs ${want} of space but the most you have is ${max}.`);
}

/** Under way already, and it won't be finished by when the next thing is wanted: a turkey that went into the fridge too late. */
function overrunIssues(n, it, next, add) {
  const gap = next?.s - it.e;
  if (n.fixed && gap < 0) {
    const nextDay = midnight(it.e) === midnight(next.s) ? "" : " the next day";
    add("late", n.d, n.st, `won't be finished until ${hhmm(it.e)}${nextDay}, and "${n.next.st.name}" is due at ${hhmm(next.s)}.`, { over: -gap });
  }
}

function waitIssues(n, it, next, { targets, lag }, add) {
  const gap = (n.last ? targets.get(n.d) + lag.get(n.d) : next?.s) - it.e;
  const allowed = n.last ? Math.max(n.wait, lag.get(n.d)) : n.wait;        // time spent dishing up isn't time spent waiting
  if (gap > allowed) {
    let what = `"${n.next?.st.name}"`;
    if (n.last) what = leadOf(n.d) ? "it's wanted" : "serving";
    const fine = allowed ? ` (${span(allowed)} is fine)` : "";
    add("wait", n.d, n.st, `finishes ${span(gap)} before ${what}${fine}.`, { gap, over: gap - allowed });
  }
}

function pinIssues(n, it, add) {
  if (n.pin && !n.fixed && (it.s < n.pin.from || it.e > n.pin.by)) {
    let when = n.st.ahead === "eve" ? "the evening before" : "in the morning";
    if (n.pin.exact) when = `at ${hhmm(n.pin.from)}`;
    add("pin", n.d, n.st, `couldn't be done ${when}. It's planned for ${hhmm(it.s)}.`);
  }
}

const whileBusy = (b) => (b.early ? b.name : `during ${b.name}`);

/** Hands-on jobs when the cook is meant to be doing something else. */
function busyIssues(n, it, all, add) {
  if (n.fixed) return;
  const b = all.find((x) => (!x.who || Number(x.who) === it.cook) && x.s < it.e && x.e > it.s);
  if (b) add("busy", n.d, n.st, `has to be done at ${hhmm(it.s)}, ${whileBusy(b)}.`);
}

/** Cooking that needs somebody when there's nobody in the kitchen. `nobody(t)` is the busy time that's to blame, if there is one. */
function awayIssues(n, it, nobody, add) {
  const start = !n.fixed && nobody(it.s), end = nobody(it.e), poke = reminders(n.st, it).find((x) => nobody(x.t));
  if (start) add("busy", n.d, n.st, `has to be started at ${hhmm(it.s)}, ${whileBusy(start)}.`);
  if (end) add("busy", n.d, n.st, `finishes at ${hhmm(it.e)}, ${whileBusy(end)}.`);
  if (poke) add("busy", n.d, n.st, `needs someone to ${poke.text[0].toLowerCase()}${poke.text.slice(1)} at ${hhmm(poke.t)}, ${whileBusy(nobody(poke.t))}.`);
}

/** Everything the plan couldn't do as asked. */
function compromises(model, at, ctx) {
  const { cooks, all, late, live } = ctx;
  const out = [];
  const add = (kind, d, st, text, more = {}) => {
    const where = st ? `: "${st.name}"` : "";
    out.push({ kind, dish: d.id, ...(st ? { stage: st.id } : {}), text: `${d.name}${where} ${text}`, ...more });
  };
  kitIssues(model, add);
  const away = awayTimes(all, cooks);
  const nobody = (t) => away.find((a) => a.s < t && a.e > t)?.by;
  for (const n of model.nodes) {
    const it = at.get(n);
    if (!it || n.fixed?.done) continue;
    const next = at.get(n.next);
    if (!live) overrunIssues(n, it, next, add);
    waitIssues(n, it, next, ctx, add);
    if (!live) pinIssues(n, it, add);
    if (n.hands) busyIssues(n, it, all, add);
    else if (n.st.uses) awayIssues(n, it, nobody, add);
  }
  for (const [d, v] of late) if (v > 0) add("late", d, null, `will be ready ${span(v)} later than you wanted.`);
  return out;
}

export function span(m) {
  m = Math.round(m);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h >= 48) {
    const hours = h % 24 ? ` ${h % 24} h` : "";
    return `${Math.floor(h / 24)} days${hours}`;
  }
  const mins = m % 60 ? ` ${m % 60} min` : "";
  return `${h} h${mins}`;
}

/* ---------- reading a schedule ---------- */

/** What a hot thing has in it during a plan, with temperatures. `stages` is every stage by id. */
const cookedIn = (res, items, stages) => Object.entries(items).filter(([id, it]) => it.res === res.id && stages[id])
  .map(([id, it]) => ({ ...it, temp: Number(asPlaced(stages[id], it).temp), tol: tolerance(stages[id]) })).filter((u) => u.temp > 0);

/** The stretches of time between things going in and coming out, leaving out any when it's empty: [{a, b, on}]. `on` is what still needs
 *  a temperature, so it's empty for what's in the past or out already. */
function stretches(used, from) {
  const edges = [...new Set(used.flatMap((u) => [u.s, u.e]))].sort((a, b) => a - b);
  const out = [];
  for (let k = 0; k + 1 < edges.length; k++) {
    const [a, b] = [edges[k], edges[k + 1]];
    const during = used.filter((u) => u.s <= a && u.e >= b);
    if (during.length) out.push({ a, b, on: b <= from ? [] : during.filter((u) => !u.done) });
  }
  return out;
}

/** The temperatures that will do for everything that's in there. With `lo` over `hi` there aren't any. */
const rangeOf = (on) => ({ lo: Math.max(...on.map((u) => u.temp - u.tol)), hi: Math.min(...on.map((u) => u.temp + u.tol)) });
const suits = (temp, { lo, hi }) => temp !== null && temp >= lo && temp <= hi;
/** The one to set. */
function tempFor(on, { lo, hi }) {
  const mean = Math.round(on.reduce((s, u) => s + u.temp, 0) / on.length / 5) * 5;
  return lo <= hi ? Math.min(hi, Math.max(lo, mean)) : mean;
}

/** It can't be turned off with something in it, or changed while something has run over. When that will come out isn't
 *  known, so the time given is only the earliest. */
const isHeld = (used, t, kind) => kind !== "preheat" && used.some((u) => u.e === t && (u.over || (kind === "off" && u.running)));

/** Whether it's been empty long enough by `a`, since `lastBusy`, to be worth turning off. Not if it's already in use again, or has
 *  been turned on since for what's next. */
function isIdle(lastBusy, a, from, set) {
  const again = a <= from || (set?.at ?? -Infinity) > lastBusy;
  return a - lastBusy > IDLE_OFF && !again;
}

/** ovenSteps() for one oven or air fryer. `set` is its entry in `dials`. */
function stepsFor(res, used, now, set) {
  const out = [];
  const from = now ?? -Infinity;
  let current = now === null ? null : set?.t || null;
  let lastBusy = null;
  const add = (t, kind, temp) => out.push({ res: res.id, t, kind, temp, ...(isHeld(used, t, kind) ? { held: true } : {}) });
  const lead = Number(res.preheat ?? KINDS[res.kind].preheat) || 0;
  const isOn = () => lastBusy !== null && current !== null;       // and has been used
  const turnOff = () => {
    add(lastBusy, "off", 0);
    current = null;
  };
  const heatFor = (on, a) => {
    const range = rangeOf(on);
    if (suits(current, range)) return;
    const temp = tempFor(on, range);
    if (current === null) add(a - lead, "preheat", temp);
    else add(Math.max(lastBusy ?? -Infinity, a - lead), "set", temp);
    current = temp;
  };
  for (const { a, b, on } of stretches(used, from)) {
    if (on.length) {
      if (isOn() && isIdle(lastBusy, a, from, set)) turnOff();
      heatFor(on, a);
    }
    lastBusy = b;
  }
  // still on with nothing left to cook: keep saying so until the cook confirms it's off
  if (isOn()) turnOff();
  return out;
}

/** Dial changes for every oven and air fryer: [{id, res, t, kind: preheat|set|off, temp, held?}]. `held` is one that has to
 *  wait for what's in there to come out.
 *  `dials` ({resId: {t: temp}}) is what the cook has confirmed; with `now`, only what's still to do is returned. */
export function ovenSteps(meal, items, { now = null, dials = {} } = {}) {
  const stages = {};
  for (const d of inOrder(meal.dishes)) for (const st of d.stages) stages[st.id] = st;
  return inOrder(meal.resources).filter(isHot).flatMap((res) => stepsFor(res, cookedIn(res, items, stages), now, dials[res.id]))
    .sort((a, b) => a.t - b.t).map((o) => ({ ...o, id: `${o.res}-${o.kind}-${o.temp}` }));
}

/** The schedule with what has really happened written over it, for a live meal. */
export function liveItems(meal, now) {
  const live = liveStages(meal, now);
  const out = {};
  for (const [id, it] of Object.entries(meal.schedule?.items || {})) {
    const v = live[id];
    if (!v) continue;
    const tap = meal.live.stages[id];
    if (v.state === "waiting") {
      out[id] = it;
      continue;
    }
    const { alt, ...rest } = it;
    const isAlt = tap ? tap.alt : alt;
    out[id] = {
      ...rest, ...(isAlt ? { alt: true } : {}), s: v.s, e: v.state === "running" ? Math.max(v.e, now) : v.e, done: v.state === "done", running: v.state === "running", over: v.state === "running" && v.e < now, res: tap?.res || it.res, ...(tap?.cook ? { cook: tap.cook } : {}) };
  }
  return out;
}

/** The whole plan as a list in time order, for the run sheet. */
export function runSheet(meal, schedule) {
  const out = [];
  for (const d of inOrder(meal.dishes)) d.stages.forEach((st, i) => {
    const it = schedule.items[st.id];
    if (!it) return;
    out.push({ t: it.s, type: "start", dish: d, stage: st, item: it });
    if (!st.hands && st.uses) out.push({ t: it.e, type: "end", dish: d, stage: st, item: it, next: d.stages[i + 1] });
    for (const { t, text, key } of reminders(st, it)) out.push({ t, type: "remind", text, key, dish: d, stage: st, item: it });
  });
  for (const o of ovenSteps(meal, schedule.items)) out.push({ t: o.t, type: "oven", oven: o });
  for (const b of busyTimes(meal)) if (!b.early) out.push({ t: b.s, type: "busy", busy: b });
  if (schedule.dishUp) out.push({ t: schedule.serve - schedule.dishUp, type: "dishup" });
  out.push({ t: schedule.serve, type: "serve" });
  const rank = { end: 0, busy: 1, oven: 1, remind: 2, start: 3, dishup: 4, serve: 5 };
  return out.sort((a, b) => a.t - b.t || rank[a.type] - rank[b.type]);
}

/** What to be reminded of during a stage, in order: [{t, text, key}]. `every` goes on repeating; `once` ([{at, text}], minutes in) doesn't. */
export function reminders(st, it) {
  const every = Number(st.every) || 0;
  const out = [];
  if (every >= 1) for (let t = it.s + every; t < it.e - 2 && out.length < 50; t += every) out.push({ t, text: st.everyText || "check it", key: `r${out.length}` });
  // Two at the same minute are told apart by their keys, so that doing one doesn't settle the other.
  (st.once || []).forEach((x, i, all) => {
    const twin = all.slice(0, i).filter((y) => y.at === x.at).length;
    const suffix = twin ? `-${twin}` : "";
    if (x.at >= 1 && it.s + x.at < it.e - 2) out.push({ t: it.s + x.at, text: x.text || "check it", key: `o${x.at}${suffix}` });
  });
  return out.sort((a, b) => a.t - b.t);
}

/** When a dish that's finishing is wanted by: nothing comes after its last stage to be late, so that's what it's measured against. */
function wantedBy(meal, d) {
  if (meal.live.served && leadOf(d) >= 0) return Infinity;       // they've eaten: nobody's waiting for it
  const { serve = Infinity, dishUp = 0, late = {}, items } = meal.schedule || {};
  return Math.max(serve - aimOf(d, dishUp) + (late[d.id] || 0), items?.[d.stages.at(-1).id]?.e ?? -Infinity);
}

/** The worse of two slips in the plan. Anything within a few minutes isn't one. */
const worse = (worst, slip) => (slip.by > GRACE && (!worst || slip.by > worst.by) ? slip : worst);

/** How far behind the plan a live meal is: null, or { by, dish, stage, unplanned }. */
export function drift(meal, now) {
  if (!meal.live) return null;
  const live = liveStages(meal, now);
  const items = meal.schedule?.items || {};
  let worst = null;
  for (const d of inOrder(meal.dishes)) {
    let ready = now;
    for (const st of d.stages) {
      const v = live[st.id];
      const it = items[st.id];
      if (v.state !== "waiting") {
        ready = Math.max(now, v.e);
        if (v.state === "running" && st === d.stages.at(-1)) worst = worse(worst, { by: Math.round(v.e - wantedBy(meal, d)), dish: d, stage: st });
        continue;
      }
      if (!it) return { by: 0, dish: d, stage: st, unplanned: true };
      worst = worse(worst, { by: Math.round(ready - it.s), dish: d, stage: st });
      ready = Math.max(ready, it.s) + minutes(asPlaced(st, it));
    }
  }
  return worst;
}

/* The alerts for one thing, for alerts(). `say` is {add, chase}: one alert, and the two that follow it up. */

function startAlerts(meal, live, d, i, words, { add, chase }) {
  const st = d.stages[i];
  const it = meal.schedule.items[st.id];
  const mine = st.hands && it.cook && cookCount(meal) > 1 ? { cook: it.cook } : {};
  const who = mine.cook && meal.names?.[it.cook] ? `${meal.names[it.cook]}: ` : "";
  const name = `${who}${d.name}: ${st.name}`;
  const body = words?.start?.(d, st, it) || "";
  add(`${st.id}-start`, it.s, name, body, mine);
  // Only the first thing that's holding a dish up is worth chasing.
  const blocked = st.after && live[st.after] && live[st.after].state !== "done";
  if ((!i || live[d.stages[i - 1].id].state !== "waiting") && !blocked) chase(`${st.id}-start`, it.s, () => `Still waiting: ${name}, due ${hhmm(it.s)}`, body, mine);
}

function endAlerts(d, st, v, words, { add, chase }) {
  const body = words?.end?.(d, st) || "";
  add(`${st.id}-end`, v.e, `${d.name}: ${st.name} time is up`, body);
  chase(`${st.id}-end`, v.e, (n) => `${d.name}: ${st.name} time was up ${n} min ago`, body);
}

function stageAlerts(meal, live, d, i, words, say) {
  const st = d.stages[i];
  const v = live[st.id];
  const self = !st.hands && !st.uses && i > 0;
  if (v.state === "waiting" && meal.schedule.items[st.id] && !self) startAlerts(meal, live, d, i, words, say);
  if (v.state !== "running") return;
  if (!v.auto && !(st.hands && !st.uses)) endAlerts(d, st, v, words, say);
  for (const x of reminders(st, v)) say.add(`${st.id}-${x.key}`, x.t, `${d.name}: ${x.text}`);
}

function ovenAlerts(meal, o, { add, chase }) {
  const res = meal.resources[o.res];
  let title = `Turn ${res.name} off`;
  if (o.kind !== "off") title = `${o.kind === "preheat" ? "Turn on" : "Change"} ${res.name}: ${dial(res, o.temp)}°C`;
  add(`oven-${o.id}`, o.t, title);
  if (o.kind !== "off") chase(`oven-${o.id}`, o.t, () => `Still waiting: ${title}, due ${hhmm(o.t)}`);
}

/** Everything worth interrupting the cook for, as [{id, at (ms), title, body, priority?, cook?, keep?}].
 *  `cook` is set on a job that's one person's. `keep` marks what still matters after "Finish". A missed step and a timer
 *  that's run out are chased twice more, `meal.nag` minutes apart; those disappear when the list is next worked out. */
export function alerts(meal, now, words) {
  if (!meal.live || !meal.schedule) return [];
  const live = liveStages(meal, now);
  const out = [];
  const add = (id, t, title, body = "", more = {}) => out.push({ id, at: Math.round(t * 60000), title, body, ...more });
  const nag = Math.max(0, Number(meal.nag ?? NAG) || 0);
  const chase = (id, t, text, body, more = {}) => {
    if (nag) for (const k of [1, 2]) add(`${id}-${k + 1}`, t + k * nag, text(k * nag), body, { ...more, ...(k === 2 ? { priority: 5 } : {}) });
  };
  const say = { add, chase };
  for (const d of inOrder(meal.dishes)) d.stages.forEach((_, i) => stageAlerts(meal, live, d, i, words, say));
  // The time of one that's held moves with the clock, so it would ring at every edit; "Done" brings it back.
  for (const o of ovenSteps(meal, liveItems(meal, now), { now, dials: meal.live.dials || {} })) if (!o.held) ovenAlerts(meal, o, say);
  for (const x of inOrder(meal.live.timers)) {
    const end = x.s + x.min;
    add(`timer-${x.id}`, end, `${x.name}: time is up`);
    chase(`timer-${x.id}`, end, (n) => `${x.name}: time was up ${n} min ago`);
  }
  const { serve, dishUp } = meal.schedule;
  if (dishUp && !meal.live.served) add("dish-up", serve - dishUp, "Dish up", `Serving at ${hhmm(serve)}`);
  add("leftovers", (meal.live.served || serve) + LEFTOVERS, "Get the leftovers into the fridge",
    "Cool them quickly, in small portions, and have them in the fridge within two hours of cooking.", { keep: true });
  return out.sort((a, b) => a.at - b.at);
}

/* ---------- before cooking starts ---------- */

const jobsLeft = (meal, now) => {
  const live = liveStages(meal, now);
  return inOrder(meal.dishes).flatMap((d) => d.stages.map((st, i) => ({ d, st, i, it: meal.schedule.items[st.id] })))
    .filter((x) => x.it && (x.st.hands || x.st.uses) && live[x.st.id].state === "waiting").sort((a, b) => a.it.s - b.it.s);
};
const dayOf = (meal) => midnight(toMin(meal.serveAt));

/** Jobs planned for before the day of the meal, in order, each with its state: what can be ticked off early. */
export function earlyJobs(meal, now) {
  if (!meal.schedule) return [];
  const live = liveStages(meal, now), day = dayOf(meal);
  return inOrder(meal.dishes).flatMap((d) => d.stages.map((st, i) => ({ d, st, i, it: meal.schedule.items[st.id], state: live[st.id].state })))
    .filter((x) => x.it && (x.st.hands || x.st.uses) && (x.it.s < day || (x.state === "done" && tapsOf(meal)[x.st.id]))).sort((a, b) => a.it.s - b.it.s);
}
/** The next thing to do in a meal that isn't being cooked: {d, st, it}, or null. */
export const nextJob = (meal, now) => (meal?.schedule && !meal.live ? jobsLeft(meal, now)[0] || null : null);

/** How long a time worked out as the soonest is good for. Shorter, and it would change while it's being read. */
export const ASAP_KEEP = 5;
/** A meal that's to be as soon as possible, when that isn't any more: something should have been started by now, and hasn't been. */
export function overtaken(meal, now) {
  if (!meal.asap || meal.live || !meal.schedule || now - meal.asap <= ASAP_KEEP) return false;
  const live = liveStages(meal, now);
  const todo = (x) => x.type === "oven" || (x.type === "start" && (x.stage.hands || x.stage.uses) && live[x.stage.id].state === "waiting");
  return runSheet(meal, meal.schedule).some((x) => x.t >= meal.asap && x.t < now - ASAP_KEEP && todo(x));
}
/** Whether its times only hold if cooking starts now. Once something's been done, such as a turkey going into the fridge, they're real ones. */
export const floating = (meal) => !!meal.asap && !meal.live && !meal.cooked && !Object.keys(tapsOf(meal)).length;

/** Reminders for a planned meal: each job before the day, and the first one of the day itself. They're marked `plan`, which is
 *  what lets the server send them when nothing's being cooked. */
export function planAlerts(meal, now, words) {
  if (meal.live || meal.quiet || !meal.schedule || (meal.cooked && !meal.paused) || floating(meal)) return [];
  const out = [];
  const add = (id, when, title, body, priority = 3) => out.push({ id, at: Math.round(when * 60000), title, body, priority, plan: true });
  const day = dayOf(meal), left = jobsLeft(meal, now);
  const live = liveStages(meal, now);
  for (const { d, st, i, it } of left.filter((x) => x.it.s < day)) {
    const name = `${d.name}: ${st.name}`, body = [`For ${meal.name}.`, words?.start?.(d, st, it)].filter(Boolean).join(" ");
    add(`${st.id}-ahead`, it.s, name, body);
    if (!i || live[d.stages[i - 1].id].state !== "waiting") add(`${st.id}-ahead-2`, it.s + 45, `Still to do: ${name}`, body);
  }
  const today = left.find((x) => x.it.s >= day);
  const oven = ovenSteps(meal, meal.schedule.items).find((o) => o.kind === "preheat" && o.t >= day);
  const t = Math.min(today?.it.s ?? Infinity, oven?.t ?? Infinity);
  if (t < Infinity) {
    const what = today?.it.s === t ? `${today.d.name}: ${today.st.name}` : `Turn ${meal.resources[oven.res]?.name} on`;
    const allowed = clockOn(day, meal.notBefore) ?? -Infinity;
    add("first-soon", Math.min(t, Math.max(t - 30, allowed)), `${meal.name}: first job at ${hhmm(t)}`, `${what}. Open Dinnertime and press Start cooking.`, 4);
    add("first-late", t + 10, `${meal.name}: the first job was due at ${hhmm(t)}`, `${what}. Press Start cooking, and the plan will catch up.`, 4);
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Frozen joints that aren't in the fridge and should be: [{d, ready, soonest, tight, min}]. The plan allows 12 hours a kg, and the source says 10
 *  to 12: `tight` is when only the shorter would do, which takes `min` minutes. */
export function stillFrozen(meal, now) {
  if (meal.live || !meal.schedule) return [];
  const live = liveStages(meal, now);
  return inOrder(meal.dishes).flatMap((d) => {
    const i = d.stages.findIndex((x) => x.thaw), move = d.stages[i - 1];
    const it = move && meal.schedule.items[move.id];
    if (!it) return [];
    const st = d.stages[i], v = live[st.id], long = minutes(st), min = Math.min(long, Math.max(1, Math.round((Number(d.kg) || long / 720) * 600)));
    const wanted = meal.schedule.items[d.stages[i + 1]?.id]?.s ?? meal.schedule.serve;
    // In the fridge, but it went in too late for the time it's been given
    if (v.state === "running") return v.e > wanted ? [{ d, ready: v.e, soonest: v.s + min, tight: v.s + min <= wanted, min, since: v.s }] : [];
    if (live[move.id].state !== "waiting" || it.s >= now - 60) return [];
    return [{ d, ready: now + long, soonest: now + min, tight: now + min <= wanted, min }];
  });
}
