/* What happens while cooking, as pure functions: what's due, the ops behind each button, what Claude may change once
 * food is on, and the record kept afterwards. Ops are {p: path, v: value} (store.js). */
import { isHot, inOrder, dial, liveStages, liveItems, ovenSteps, span, asPlaced, tapsOf, alerts, stampOf, reminders, plan as planFor, soonest, localInput, ASAP_KEEP } from "./planner.js";
import { applyOp } from "./store.js";

export const applyOps = (m, ops) => ops.reduce((d, op) => applyOp(d, op), structuredClone(m));
export const findStage = (m, sid) => {
  for (const d of inOrder(m.dishes)) for (const st of d.stages) if (st.id === sid) return { d, st };
  return null;
};

/** Whether a reminder partway through a stage has been dealt with, since the stage was started at `s`. Doing one that repeats settles
 *  the ones before it too. */
export function nudged(m, sid, key, s) {
  const seen = Object.entries(m.live?.nudged?.[sid] || {}).filter(([, at]) => at >= s).map(([k]) => k);
  const turn = (k) => (k.startsWith("r") ? Number(k.slice(1)) : -1);
  return seen.includes(key) || (turn(key) >= 0 && seen.some((k) => turn(k) > turn(key)));
}
/** Reminders that have rung in stages still under way, and haven't been dealt with: [{t, d, st, nudge: {key, text}}]. Of one that
 *  repeats, only the latest: turning it once is enough. */
export function nudgesDue(m, now) {
  const live = liveStages(m, now);
  return inOrder(m.dishes).flatMap((d) => d.stages.flatMap((st) => {
    const v = live[st.id];
    if (v.state !== "running") return [];
    const rung = reminders(st, v).filter((x) => x.t <= now), latest = rung.findLast((x) => x.key.startsWith("r"));
    return rung.filter((x) => (x === latest || !x.key.startsWith("r")) && !nudged(m, st.id, x.key, v.s)).map(({ t, key, text }) => ({ t, d, st, nudge: { key, text } }));
  })).sort((a, b) => a.t - b.t);
}
export const nudgeOps = (sid, key, now) => [{ p: ["live", "nudged"], v: {}, init: true }, { p: ["live", "nudged", sid], v: {}, init: true }, { p: ["live", "nudged", sid, key], v: now }];

/** Everything left to do at `now`: {due, running, next, done}, each in time order. A row has `t` and one of
 *  `nudge` (with `d` and `st`, the stage it's partway through), `st` (with `d`), `oven`, `timer` or `dishup`. */
export function agenda(m, now) {
  const s = m.schedule;
  const live = liveStages(m, now);
  // Whole minutes: an overrunning stage's end moves with the clock, and redrawing every second would lose taps.
  const items = liveItems(m, Math.floor(now));
  const due = nudgesDue(m, now), running = [], next = [], done = [];
  for (const o of ovenSteps(m, items, { now: Math.floor(now), dials: m.live.dials || {} })) (o.t <= now + 1 && !o.held ? due : next).push({ t: o.t, oven: o });
  for (const d of inOrder(m.dishes)) d.stages.forEach((st, i) => {
    const v = live[st.id];
    const row = { d, st, v, it: s.items[st.id], prev: i ? { st: d.stages[i - 1], v: live[d.stages[i - 1].id] } : null };
    if (v.state === "done") done.push({ ...row, t: v.e });
    else if (v.state === "running") running.push({ ...row, t: v.e });
    else if (!row.it) next.push({ ...row, t: Infinity });
    else if (st.hands || st.uses || !i) (row.it.s <= now + 1 && row.prev?.v.state !== "waiting" ? due : next).push({ ...row, t: row.it.s });
  });
  for (const x of inOrder(m.live.timers)) running.push({ t: x.s + x.min, timer: x });
  if (s.dishUp && !m.live.served) (s.serve - s.dishUp <= now ? due : next).push({ t: s.serve - s.dishUp, dishup: true });
  // What's been done to the ovens, and when dinner went out, are done too: they can be put right from there.
  for (const x of inOrder(m.live.log)) done.push({ t: x.at, log: x });
  if (m.live.served) done.push({ t: m.live.served, served: true });
  for (const l of [due, running, next]) l.sort((a, b) => a.t - b.t);
  done.sort((a, b) => b.t - a.t);
  return { due, running, next, done };
}

/* ---------- the buttons ---------- */

const setLive = (sid, v) => ({ p: ["live", "stages", sid], v });

/** The stages that starting or finishing `sid` ends, since they come before it in its dish. */
export function endedBy(m, sid, now) {
  const { d } = findStage(m, sid);
  const live = liveStages(m, now);
  return d.stages.slice(0, d.stages.findIndex((s) => s.id === sid)).filter((st) => live[st.id].state === "running").map((st) => ({ d, st }));
}

/** Ops marking everything before `sid` in its dish as finished, since starting it means they are. */
function finishBefore(m, sid, at, now) {
  const { d } = findStage(m, sid);
  const live = liveStages(m, now);
  const ops = [];
  for (const st of d.stages) {
    if (st.id === sid) break;
    const v = live[st.id];
    if (v.state === "running") ops.push(setLive(st.id, { ...(m.live.stages[st.id] || { s: v.s }), e: Math.max(v.s, at) }));
    if (v.state === "waiting") ops.push(setLive(st.id, { s: at, e: at }));
  }
  return ops;
}

/** `at` is when it happened, which may be a while before `now`; `cook` is who's doing it, if that's known. */
export const startOps = (m, sid, now, { at = now, cook = 0 } = {}) => {
  const it = m.schedule.items[sid];
  const who = cook || it?.cook;
  return [...finishBefore(m, sid, at, now), setLive(sid, { s: at, res: it?.res || "", ...(findStage(m, sid).st.hands && who ? { cook: who } : {}), ...(it?.alt ? { alt: true } : {}) })];
};
export const doneOps = (m, sid, now, { at = now } = {}) => {
  const was = m.live.stages[sid] || (liveStages(m, now)[sid].state === "running" ? { s: liveStages(m, now)[sid].s } : { s: at });
  return [...finishBefore(m, sid, at, now), setLive(sid, { ...was, e: Math.max(was.s, at) })];
};
export const undoOps = (m, sid) => {
  const { e, ...was } = m.live.stages[sid];
  // finished after really running: back to running; otherwise it never started
  return [e !== undefined && e - was.s > 0.5 ? setLive(sid, was) : { p: ["live", "stages", sid], del: true }];
};
/** `by` more minutes, counted from now if its time is already up. */
export const extendOps = (m, sid, now, by = 5) => {
  const t = m.live.stages[sid];
  return [setLive(sid, { ...t, ext: (t.ext || 0) + by + Math.max(0, now - liveStages(m, now)[sid].e) })];
};
export const dialOps = (res, fan, now) => [{ p: ["live", "dials", res], v: { t: fan || null, at: now } }];
/** The same, remembered in the Done list with what it was before, so that it can be undone. */
export const dialLogOps = (m, res, fan, now, id) => [...dialOps(res, fan, now), { p: ["live", "log"], v: {}, init: true },
  { p: ["live", "log", id], v: { id, order: now, at: now, res, t: fan || null, was: m.live.dials?.[res] || null } }];
export const undoDialOps = (m, id) => {
  const x = m.live.log[id];
  const last = !inOrder(m.live.log).some((y) => y.res === x.res && y.at > x.at);       // one that's been changed since stays as it is
  return [...(last ? [x.was ? { p: ["live", "dials", x.res], v: x.was } : { p: ["live", "dials", x.res], del: true }] : []), { p: ["live", "log", id], del: true }];
};
/** Say when a running stage really started, or when it will finish. Moving the start keeps its length. */
export function adjustOps(m, sid, now, { start = null, end = null } = {}) {
  const t = m.live.stages[sid], st = asPlaced(findStage(m, sid).st, t);
  const s = start ?? t.s, was = liveStages(m, now)[sid];
  const e = Math.max(s + 1, end ?? s + (was.e - was.s));
  return [setLive(sid, { ...t, s, ext: e - s - (Number(st.min) || 1) })];
}
/** It's gone somewhere else: another oven, or its second choice of equipment. */
export const moveOps = (m, sid, res, alt) => { const { alt: _, ...t } = m.live.stages[sid]; return [setLive(sid, { ...t, res, ...(alt ? { alt: true } : {}) })]; };

/* ---------- before cooking starts, and stopping for now ---------- */

const early = (m) => (m.paused ? ["paused", "stages"] : ["early"]);
/** Tick off a job before cooking has started. What comes before it in its dish must be done too. */
export function earlyOps(m, sid, now) {
  const { d } = findStage(m, sid);
  const live = liveStages(m, now), taps = tapsOf(m), ops = m.paused ? [] : [{ p: ["early"], v: {}, init: true }];
  for (const st of d.stages) {
    if (live[st.id].state !== "done") ops.push({ p: [...early(m), st.id], v: { s: taps[st.id]?.s ?? live[st.id].s ?? now, e: now } });
    if (st.id === sid) return ops;
  }
  return ops;
}
export const undoEarlyOps = (m, sid) => [{ p: [...early(m), sid], del: true }];
/** Jobs that were planned for an earlier day and haven't been ticked off: asked about when cooking starts. */
export function missed(m, now) {
  const live = liveStages(m, now), today = new Date(now * 60000).setHours(0, 0, 0, 0) / 60000;
  return inOrder(m.dishes).flatMap((d) => d.stages.map((st) => ({ d, st, it: m.schedule.items[st.id] })))
    .filter((x) => x.it && (x.st.hands || x.st.uses) && live[x.st.id].state === "waiting" && x.it.s < today).sort((a, b) => a.it.s - b.it.s);
}
const asText = (t) => localInput(new Date(t * 60000));
/** For a meal that's to be as soon as possible: when that is, if it starts now. None if that's been worked out already, and only just;
 *  `exact` does it again anyway. `asap` is the minute it's from, and the serving time is kept with it like any other. They're marked
 *  so that they never replace a time somebody has chosen, or the times of a meal that's being cooked. */
export function asapOps(m, now, exact = false) {
  if (!m.asap || m.live) return [];
  const fresh = !exact && now >= m.asap && now - m.asap <= ASAP_KEEP;
  if (fresh && m.schedule?.of === stampOf(m)) return [];
  const from = fresh ? m.asap : Math.floor(now);
  const serve = Object.keys(m.dishes).length ? soonest(m, from) : from;
  return [{ p: ["asap"], v: from }, { p: ["serveAt"], v: asText(serve) }].map((op) => ({ ...op, idle: true, soon: true }));
}
/** Serve it as soon as it can be, while it's being cooked. */
export const soonestOps = (m, now) => [{ p: ["serveAt"], v: asText(soonest(m, now)) }];

/** Start cooking, with what's been done already. `done` is ids of stages the cook says are done, which is taken as when they were planned. */
export function beginOps(m, now, done = []) {
  if (m.asap) {
    // Now it has a start, it has a time like any other meal, and that won't move by itself.
    const set = asapOps(m, now, true), timed = applyOps(m, set), rest = { ...timed };
    delete rest.asap;
    const ops = [{ p: ["serveAt"], v: timed.serveAt }, { p: ["schedule"], v: { ...planFor(timed), of: stampOf(rest) } }];
    rest.schedule = ops.at(-1).v;
    return [...ops, ...beginOps(rest, now, done), { p: ["asap"], del: true }];
  }
  const { items, serve } = m.schedule;
  let after = m;
  for (const sid of done) after = applyOps(after, earlyOps(after, sid, Math.min(now, items[sid].e)));
  const plan = Object.fromEntries(Object.entries(items).map(([k, it]) => [k, { s: it.s, e: it.e }]));
  return sameplan(m, [{ p: ["live"], v: { startedAt: now, stages: structuredClone(tapsOf(after)), before: structuredClone(tapsOf(after)), dials: {}, timers: {}, plan, target: serve } }, { p: ["early"], v: {} }, ...(m.paused ? [{ p: ["paused"], del: true }] : [])]);
}
/** Starting to cook doesn't change the plan, only how what's been done is kept: so it's still up to date if it was. */
const sameplan = (m, ops) => (m.schedule?.of === stampOf(m) ? [...ops, { p: ["schedule", "of"], v: stampOf(applyOps(m, ops)) }] : ops);
/** An early job ticked off on a phone that didn't know cooking had started belongs with the rest of what's been done. */
export const lateTicks = (m) => (m.live ? Object.entries(m.early || {}) : []).flatMap(([sid, t]) => [...(m.live.stages[sid] || !findStage(m, sid) ? [] : [setLive(sid, t)]), { p: ["early", sid], del: true }]);
/** Stopped for now. The times go with it, so that carrying on doesn't change them: dinner may have been moved. */
export const pauseOps = (m, now) => [{ p: ["paused"], v: { ...m.live, at: now, schedule: m.schedule } }, { p: ["live"], v: null }];
const COLD = 180;          // minutes stopped after which nothing's assumed about an oven
export function resumeOps(m, now) {
  const { schedule, at = now, ...live } = m.paused;
  return [{ p: ["live"], v: { ...live, ...(now - at > COLD ? { dials: {} } : {}) } }, { p: ["paused"], del: true }, ...(schedule ? [{ p: ["schedule"], v: schedule }] : [])];
}
/** The plan for a meal that's been stopped for now: the one it had, unless something has been changed since. Otherwise null. */
export function keptPlan(m) {
  const s = m.paused?.schedule;
  return s?.of === stampOf({ ...m, live: m.paused }) ? { ...s, of: stampOf(m) } : null;
}
/** What was ticked off before cooking started, for starting again from the beginning. */
export const startOverOps = (m) => [{ p: ["paused"], del: true }, { p: ["early"], v: m.paused?.before || {} }];

/* ---------- the thermometer ---------- */

export const readingOps = (_, sid, t, now, id) => [{ p: ["live", "temps"], v: {}, init: true }, { p: ["live", "temps", sid], v: {}, init: true },
  { p: ["live", "temps", sid, id], v: { t, at: now } }];
export const readings = (m, sid) => Object.values(m.live?.temps?.[sid] || {}).sort((a, b) => a.at - b.at);
/** When meat might reach `target`, going by its readings: {at, by, again} in minutes, {reached: true}, or null when they can't say.
 *  It slows down towards the end, so this leans late: `at` is a straight line from the last two, `by` allows a third more. It's for planning
 *  the rest of dinner, never for saying that the meat is done. */
export function estimate(list, target) {
  const last = list.at(-1);
  if (!last || !target) return null;
  if (last.t >= target) return { reached: true };
  const before = list.findLast((x) => x.at <= last.at - 8 && x.t < last.t);
  if (!before) return null;
  const rate = (last.t - before.t) / (last.at - before.at);
  const left = (target - last.t) / rate;
  if (!(left > 0) || left > 600) return null;
  const up = (x) => Math.ceil(x / 5) * 5;
  return { at: last.at + up(left), by: last.at + up(left * 1.33), again: last.at + Math.max(5, Math.round(left * 0.7)) };
}

/* ---------- buttons on a notification ---------- */

/** The server fills these in when the button's pressed: it knows the time, and nothing about plans. */
const NOW = 9e9;
const fill = (v) => {
  if (v === NOW) return "$now";
  if (Array.isArray(v)) return v.map(fill);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]));
  return v;
};
/** Each alert that has something to press gets `acts`: [{id, label, ops, drop, then}]. `drop` are the alerts that stop applying, `then` new ones,
 *  with `in` (ms after the press) for those that depend on it. Meat is never called done from here: that needs its temperature. */
export function withActs(m, list, now, words, hasCheck, id, old = []) {
  const kept = new Map(old.filter((a) => a.token).map((a) => [a.id + a.at, a.token]));
  let left = 12;
  return list.map((a) => {
    const x = /^(.+)-(start|end)(?:-\d)?$/.exec(a.id), f = x && findStage(m, x[1]);
    if (!f || a.at < (now - 60) * 60000 || left <= 0) return a;
    left--;
    const sid = f.st.id, at = Math.max(now, a.at / 60000), t = m.live.stages[sid];
    // Starting or finishing it says that everything before it is done, tapped or not: never for something that has to be checked.
    const states = liveStages(m, at), before = f.d.stages.slice(0, f.d.stages.indexOf(f.st));
    const ready = !before.some((y) => states[y.id].state !== "done" && hasCheck(f.d, y)), safe = ready && !hasCheck(f.d, f.st);
    const press = [];
    if (x[2] === "start" && ready) press.push(["start", "Started", (when) => startOps(m, sid, at, { at: when })]);
    if (x[2] === "end" && safe) press.push(["done", "Done", (when) => doneOps(m, sid, at, { at: when })]);
    // Counted from now if its time is up already, and it's the stage's own end that says so: this may be the second time of asking.
    if (x[2] === "end") { const by = safe ? 5 : 10, end = t.s + (Number(asPlaced(f.st, t).min) || 1) + (t.ext || 0); press.push(["more", `+${by} min`, (when) => [setLive(sid, { ...t, ext: when === NOW ? { $more: [t.ext || 0, end, by] } : (t.ext || 0) + by + Math.max(0, when - end) })]]); }
    const acts = press.map(([key, label, make]) => {
      const then = (when) => new Map(alerts(applyOps(m, make(when)), when, words).map((b) => [b.id, b]));
      const [one, two] = [then(at), then(at + 7)], was = new Map(list.map((b) => [b.id, b]));
      return { id: key, label, ops: make(NOW).map((op) => ({ ...op, v: fill(op.v) })), drop: list.filter((b) => one.get(b.id)?.at !== b.at).map((b) => b.id),
        then: [...one.values()].filter((b) => was.get(b.id)?.at !== b.at).map((b) => (two.get(b.id)?.at === b.at ? b : { ...b, at: undefined, in: Math.max(0, b.at - Math.round(at * 60000)) })) };
    });
    return acts.length ? { ...a, token: kept.get(a.id + a.at) || id(), acts } : a;
  });
}
export const timerOps = (_, timer) => [{ p: ["live", "timers"], v: {}, init: true }, { p: ["live", "timers", timer.id], v: timer }];

/* ---------- "the turkey's in, and the potatoes are done" ---------- */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(v) || 0)));
const ago = (n) => (n ? ` ${span(n)} ago` : "");

const ALREADY = { waiting: "hasn't been started", running: "is already under way", done: "is already done" };
/** start, done, extend or undo. Like the others below, returns {text, ops}, or {no} saying why it can't be done. `cur` is the meal as the actions
 *  before this one leave it. */
function stageAction(m, cur, a, now) {
  const f = findStage(m, a.stage_id);
  if (!f) return { no: "Something that isn't in this meal." };
  const sid = f.st.id, name = `${f.d.name}: ${f.st.name}`, at = now - a.back;
  const v = liveStages(cur, now)[sid];
  if (a.type === "start" && v.state === "waiting") return { text: `${name}: started${ago(a.back) || " now"}`, ops: startOps(cur, sid, now, { at }) };
  if (a.type === "done" && v.state !== "done") return { text: `${name}: done${ago(a.back)}`, ops: doneOps(cur, sid, now, { at }) };
  if (a.type === "extend" && v.state === "running" && !v.auto && a.minutes > 0) return { text: `${name}: ${span(a.minutes)} more`, ops: extendOps(cur, sid, now, a.minutes) };
  if (a.type === "undo" && cur.live.stages[sid]) return { text: `${name}: undo`, ops: undoOps(cur, sid) };
  return { no: `${name} ${a.type === "extend" && a.minutes <= 0 ? "can't be extended by that" : ALREADY[v.state]}.` };
}
/** oven_set or oven_off. */
function ovenAction(m, cur, a, now, id) {
  const res = m.resources[a.resource_id];
  if (a.type === "oven_set" && isHot(res)) {
    const said = clamp(a.temp_c, 30, 300);
    return { text: `${res.name}: on at ${said}°C`, ops: dialLogOps(cur, res.id, said - dial(res, 0), now, id()) };
  }
  if (a.type === "oven_off" && isHot(res)) return { text: `${res.name}: off`, ops: dialLogOps(cur, res.id, null, now, id()) };
  return { no: "An oven that isn't in this kitchen." };
}
/** Any one action, or {move, text} for dinner itself, which has no ops: the cook sees what moves first. */
function readAction(m, cur, a, now, id) {
  if (["start", "done", "extend", "undo"].includes(a.type)) return stageAction(m, cur, a, now);
  if (a.type?.startsWith("oven")) return ovenAction(m, cur, a, now, id);
  const f = a.type === "reading" && findStage(m, a.stage_id);
  if (f && clamp(a.temp_c, 0, 120) > 0) {
    const t = clamp(a.temp_c, 1, 120);
    return { text: `${f.d.name}: ${t}°C inside${ago(a.back)}`, ops: readingOps(cur, f.st.id, t, now - a.back, id()) };
  }
  if (a.type === "timer" && a.minutes > 0) {
    const name = String(a.name || "Timer").slice(0, 60);
    return { text: `Timer: ${name}, ${span(a.minutes)}`, ops: timerOps(cur, { id: id(), name, s: now - a.back, min: a.minutes }) };
  }
  if (a.type === "move_dinner" && a.minutes) return { move: a.minutes, text: `Dinner ${span(Math.abs(a.minutes))} ${a.minutes > 0 ? "later" : "earlier"} (you'll see what moves first)` };
  return { no: "Something I couldn't match to this meal." };
}

/** Claude's reading of what the cook said -> what the buttons would do. Each action is checked against the meal as the
 *  ones before it leave it. Returns { list: [{text, ops} | {text, move}], dropped: [text] }. */
export function readActions(m, actions, now, id) {
  const list = [], dropped = [];
  let cur = m;
  for (const a of (Array.isArray(actions) ? actions : []).slice(0, 20)) {
    const { no, ...does } = readAction(m, cur, { ...a, minutes: clamp(a.minutes, -720, 720), back: clamp(a.minutes_ago, 0, 720) }, now, id);
    if (no) { dropped.push(no); continue; }
    if (does.ops) cur = applyOps(cur, does.ops);
    list.push(does);
  }
  return { list, dropped };
}

/* ---------- changing a dish that's already cooking ---------- */

/** `fresh` is a new version of `old`. Stages that are done or running stay exactly as they are and in their place; only
 *  what's still waiting comes from the new version. Returns { dish }, or { error } if the two can't be fitted together. */
export function protect(old, fresh, states) {
  const kept = old.stages.filter((st) => states[st.id]?.state !== "waiting");
  if (!kept.length) return { dish: fresh };
  const known = new Set(old.stages.map((s) => s.id));
  const plain = (s) => s.name.trim().toLowerCase();
  let after = -1;            // where in the new version the last of the kept stages is
  for (const k of kept) {
    let i = fresh.stages.findIndex((s, j) => j > after && s.id === k.id);
    if (i < 0) i = fresh.stages.findIndex((s, j) => j > after && !known.has(s.id) && plain(s) === plain(k));
    if (i > after + 1) return { error: `It puts "${fresh.stages[after + 1].name}" before "${k.name}", which has already started.` };
    if (i >= 0) { after = i; continue; }
    const instead = fresh.stages[after + 1];
    if (instead && !known.has(instead.id) && k.uses && instead.uses === k.uses) return { error: `It replaces "${k.name}", which has already started, with "${instead.name}".` };
  }
  return { dish: { ...fresh, stages: [...kept, ...fresh.stages.slice(after + 1)] } };
}

/* ---------- afterwards ---------- */

/** What really happened, kept when cooking finishes. Names are copied in: the dishes may be edited later. */
export function record(m, now) {
  const live = liveStages(m, now);
  const stages = {};
  for (const d of inOrder(m.dishes)) for (const st of d.stages) {
    const tap = m.live.stages[st.id];
    if (!tap) continue;
    const plan = m.live.plan?.[st.id] || m.schedule?.items?.[st.id] || live[st.id];
    stages[st.id] = { dish: d.name, name: st.name, min: st.min, s: Math.round(tap.s), e: Math.round(tap.e ?? Math.min(now, live[st.id].e)), ps: plan.s, pe: plan.e,
      ...(tap.alt ? { alt: true, min: asPlaced(st, tap).min } : {}), ...(readings(m, st.id).length ? { temps: readings(m, st.id).map((x) => ({ t: x.t, at: Math.round(x.at) })) } : {}) };
  }
  const { serve, target } = m.schedule;
  return { startedAt: m.live.startedAt, finishedAt: Math.round(now), target: m.live.target ?? target, served: Math.round(m.live.served || (now >= serve ? serve : 0)) || null, stages };
}

/** Stages that took noticeably more or less time than they were given: [{d, st, took, was}]. */
export function surprises(m) {
  return inOrder(m.dishes).flatMap((d) => d.stages.flatMap((st) => {
    const x = m.cooked?.stages[st.id];
    const took = x ? x.e - x.s : 0;
    if (took < 1) return [];             // "Already done" says nothing about how long it took
    return Math.abs(took - x.min) >= Math.max(3, x.min * 0.1) ? [{ d, st, took, was: x.min }] : [];
  }));
}
