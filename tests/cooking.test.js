import test from "node:test";
import assert from "node:assert/strict";
import { plan, toMin, liveStages, stampOf, runSheet } from "../site/planner.js";
import { LIBRARY } from "../site/library.js";
import { agenda, applyOps, readActions, protect, record, surprises, startOps, doneOps, extendOps, undoOps, dialLogOps, undoDialOps, adjustOps, earlyOps,
  undoEarlyOps, missed, beginOps, pauseOps, resumeOps, readingOps, readings, estimate, withActs, lateTicks, keptPlan, startOverOps, nudgesDue, nudgeOps, asapOps, soonestOps } from "../site/cooking.js";
import { alerts } from "../site/planner.js";
import { dishFrom, dishFromAi, dishFromRecipe, recipeFromAi, recipeChange, notesOps, onceFrom, newOnce, longer, amountsFor, bundle, unbundle, fanTemp, minutesIn, menuDishes, resize, kitchenOf, sameKitchen, kitchenOps } from "../site/suggest.js";
import { recipeFor, madeFor, notesOff, shoppingList } from "../site/shopping.js";
import { statusLine, replanSummary, mealText, changeText, checkOf, spoken, needsText, daysAway, tidyRows, esc } from "../site/words.js";

const SERVE = "2026-12-25T14:00";
const T = toMin(SERVE);
const st = (id, name, min, o = {}) => ({ id, name, min, hands: false, uses: "", space: 0, temp: 0, maxWait: 60, ...o });
const oven = (id, name, min, temp, o) => st(id, name, min, { uses: "oven", space: 1, temp, ...o });
/** A turkey and some potatoes, being cooked since well before the first job. */
function meal(o = {}) {
  const m = {
    kind: "meal", name: "Dinner", serveAt: SERVE, cooks: 1, guests: 6, dishUp: 0, nag: 0,
    resources: { oven: { id: "oven", name: "Main oven", kind: "oven", capacity: 3, fan: true, preheat: 15, order: 1 }, hob: { id: "hob", name: "Hob", kind: "hob", capacity: 4, order: 2 } },
    dishes: {
      t: { id: "t", name: "Turkey", order: 1, readyBefore: 0, stages: [st("t1", "Season", 15, { hands: true }), oven("t2", "Roast", 180, 160, { check: { temp: 75, text: "" } }), st("t3", "Rest", 45), st("t4", "Carve", 15, { hands: true })] },
      p: { id: "p", name: "Potatoes", order: 2, readyBefore: 0, stages: [st("p1", "Peel", 15, { hands: true, maxWait: 600 }), st("p2", "Parboil", 15, { uses: "hob", space: 1, maxWait: 5 }), oven("p3", "Roast", 50, 180)] },
    },
    ...o,
  };
  m.schedule = plan(m);
  m.live = { startedAt: T - 500, stages: {}, dials: {}, timers: {}, plan: m.schedule.items, target: T };
  return m;
}
const when = (m, id) => m.schedule.items[id].s;
let n = 0;
const id = () => "x" + ++n;

test("the buttons: starting something finishes what comes before it, and can be back-dated", () => {
  let m = meal();
  const now = when(m, "t2") + 10;
  m = applyOps(m, startOps(m, "t2", now, { at: now - 10 }));
  assert.deepEqual(m.live.stages.t2, { s: now - 10, res: "oven" });
  assert.equal(liveStages(m, now).t1.state, "done");
  m = applyOps(m, extendOps(m, "t2", now + 200, 10));              // time ran out 10 minutes ago: ten more from now
  assert.equal(liveStages(m, now + 200).t2.e, now + 210);
  m = applyOps(m, doneOps(m, "t2", now + 200));
  assert.equal(liveStages(m, now + 201).t3.state, "running");
  m = applyOps(m, undoOps(m, "t2"));
  assert.equal(liveStages(m, now + 200).t2.state, "running");
});

test("what the cook said becomes the same ops as the buttons, checked first", () => {
  const m = meal();
  const now = when(m, "t2") + 12;
  const { list, dropped } = readActions(m, [
    { type: "start", stage_id: "t2", minutes_ago: 10 }, { type: "done", stage_id: "p2" }, { type: "extend", stage_id: "t2", minutes: 20 },
    { type: "oven_set", resource_id: "oven", temp_c: 180 }, { type: "timer", name: "Plates", minutes: 10 }, { type: "move_dinner", minutes: 30 },
    { type: "start", stage_id: "t2" }, { type: "extend", stage_id: "p3", minutes: 5 }, { type: "done", stage_id: "nope" }, { type: "undo", stage_id: "t4" }, { type: "oven_set", resource_id: "hob", temp_c: 180 }, { type: "explode" },
  ], now, id);
  assert.deepEqual(list.map((x) => x.text), ["Turkey: Roast: started 10 min ago", "Potatoes: Parboil: done", "Turkey: Roast: 20 min more", "Main oven: on at 180°C", "Timer: Plates, 10 min",
    "Dinner 30 min later (you'll see what moves first)"]);
  assert.equal(dropped.length, 6);
  const after = applyOps(m, list.flatMap((x) => x.ops || []));
  const live = liveStages(after, now);
  assert.deepEqual([live.t2.s, live.t2.e, live.p1.state, live.p2.state, live.p3.state], [now - 10, now - 10 + 200, "done", "done", "waiting"]);
  assert.equal(after.live.dials.oven.t, 180);
  assert.equal(after.schedule.serve, T, "it never re-plans by itself");
  // what's said is what's on the dial
  m.resources.oven.fan = false;
  assert.equal(applyOps(m, readActions(m, [{ type: "oven_set", resource_id: "oven", temp_c: 200 }], now, id).list[0].ops).live.dials.oven.t, 180);
});

test("Claude's change to a dish that's cooking leaves what's started alone", () => {
  const m = meal();
  const now = when(m, "t2") + 30;
  m.live.stages = { t1: { s: now - 60, e: now - 40 }, t2: { s: now - 30, res: "oven" } };
  const states = liveStages(m, now);
  const old = m.dishes.t;
  const ai = (stages) => dishFromAi({ name: "Turkey", ready_before: 0, stages: stages.map(([sid, name, minutes, uses = "none"]) => ({ id: sid, name, minutes, uses, hands: false, space: 1, temp_fan_c: 160, max_wait: 5 })) }, m, old);
  // the running stage came back without its id, and longer
  let r = protect(old, ai([["", "Season", 5], ["", "Roast", 240, "oven"], ["t3", "Rest", 30], ["t4", "Carve", 10]]), states);
  assert.deepEqual(r.dish.stages.map((s) => [s.id, s.min]), [["t1", 15], ["t2", 180], ["t3", 30], ["t4", 10]]);
  // left out altogether
  r = protect(old, ai([["t3", "Rest", 30], ["", "Slice", 5]]), states);
  assert.deepEqual(r.dish.stages.slice(0, 3).map((s) => s.id), ["t1", "t2", "t3"]);
  assert.equal(r.dish.stages.length, 4);
  assert.match(protect(old, ai([["", "Brine", 60], ["t1", "Season", 5], ["t2", "Roast", 10, "oven"]]), states).error, /Brine/);
  assert.match(protect(old, ai([["t1", "Season", 5], ["", "Hot blast", 25, "oven"], ["t3", "Rest", 30]]), states).error, /replaces "Roast"/);
  assert.match(protect(old, ai([["t2", "Roast", 5, "oven"], ["t1", "Season", 5]]), states).error, /puts "Roast" before "Season"/);
  // nothing started: it's all Claude's
  m.live.stages = {};
  assert.equal(protect(old, ai([["", "Roast", 240, "oven"]]), liveStages(m, now)).dish.stages.length, 1);
});

test("a dish from Claude keeps links, limits and notes it wasn't asked about", () => {
  const m = meal();
  Object.assign(m.dishes.t.stages[1], { tol: 20, how: ["Baste"], after: "p1", ahead: "eve" });
  const s = (o) => ({ id: "t2", name: "Roast", minutes: 100, uses: "oven", space: 1, temp_fan_c: 170, max_wait: 0, ...o });
  const [a] = dishFromAi({ name: "T", stages: [s()] }, m, m.dishes.t).stages;
  assert.deepEqual([a.id, a.tol, a.how[0], a.after, a.ahead, a.check.temp], ["t2", 20, "Baste", "p1", "eve", 75]);
  const [b] = dishFromAi({ name: "T", kg: 4, stages: [s({ after_stage_id: "", check_temp_c: 70, check_text: "" })] }, m, m.dishes.t).stages;
  assert.deepEqual([b.after, b.check.temp], ["", 70]);
  assert.equal(dishFromAi({ stages: [s({ after_stage_id: "gone" })] }, m).stages[0].after, "");
  assert.equal(dishFromAi({ stages: [s({ after_stage_id: "p2" })] }, m).stages[0].after, "p2");
});

test("a draft menu uses the library's own timings, and gravy waits for the roast", () => {
  const m = { ...meal(), dishes: {}, guests: 10 };
  const [gravy, ham, nut] = menuDishes([{ library_key: "gravy", stages: [] }, { library_key: "gammon", kg: 3, stages: [] }, { library_key: "", name: "Lentil loaf", ready_before: 0, stages: [{ id: "", name: "Bake", minutes: 50, uses: "oven", space: 1, temp_fan_c: 170, max_wait: 10 }] }], m);
  assert.deepEqual([gravy.name, ham.name, nut.name], ["Gravy", "Glazed ham", "Lentil loaf"]);
  const lib = LIBRARY.find((e) => e.key === "gammon").stages({ n: 10, kg: 3 });
  assert.deepEqual(ham.stages.map((s) => s.min), lib.map((s) => s.min));
  assert.ok(ham.stages.some((s) => s.id === gravy.stages[0].after));
  assert.deepEqual([ham.kg, ham.ai, nut.ai], [3, undefined, true]);
});

test("more people: what the library would change, and what the cook already has", () => {
  const m = meal();
  const [spuds, pigs, peas] = ["roasties", "pigs", "peas"].map((k) => dishFrom(LIBRARY.find((e) => e.key === k), m));
  pigs.stages[1].min = 50;
  pigs.stages[0].note = "mine";
  m.dishes = { [spuds.id]: spuds, [pigs.id]: pigs, [peas.id]: peas };
  const rows = resize(m, 12);
  assert.deepEqual(rows.map((r) => [r.d.name, r.edited]), [["Roast potatoes", false], ["Pigs in blankets", true], ["Peas", false]].sort((a, b) => rows.findIndex((r) => r.d.name === a[0]) - rows.findIndex((r) => r.d.name === b[0])));
  const row = (d) => rows.find((r) => r.d === d);
  assert.match(row(spuds).text, /peel and cut 15 → 25 min.*roast 1 → 2 shelves/);
  assert.deepEqual(row(spuds).stages.map((s) => s.id), spuds.stages.map((s) => s.id));
  const [pan] = row(peas).stages;
  assert.deepEqual([peas.stages[0].min, pan.min, pan.once[0].at, pan.note], [12, 16, 12, "About 12 min for the water to boil, then 4."], "a bigger pan takes longer to boil, and they go in later");
  assert.deepEqual([row(pigs).stages[0].min, row(pigs).stages[0].note, row(pigs).stages[1].min], [15, "mine", 50], "only what depends on the number of people");
  assert.deepEqual(resize(m, 6), []);
});

test("where are we: on time, behind, and finished", () => {
  let m = meal();
  const s = when(m, "t2");
  assert.match(statusLine(m, when(m, "t1") - 60), /^On time for 14:00\. Next is /);
  m = applyOps(m, startOps(m, "t2", s));
  m.live.dials.oven = { t: 160 };
  assert.match(statusLine(m, s + 1), /^On time for 14:00\. Turkey comes out at 12:55\. Next is .* free\.$/);
  assert.match(statusLine(m, when(m, "p1") + 20), /^Running \d+ min behind for 14:00\..*To do now: Potatoes: Peel/);
  for (const x of ["t1", "t2", "t3", "t4", "p1", "p2", "p3"]) m.live.stages[x] = { s: s, e: s + 1 };
  m.live.dials.oven = { t: null };
  assert.equal(statusLine(m, T + 5), "Everything's done.");
  m.schedule.dishUp = 10;
  assert.deepEqual(agenda(m, T - 5).due.map((r) => r.dishup), [true]);
});

test("something overrunning at the end of its dish: behind, and the oven stays on till it's out", () => {
  let m = meal({ dishUp: 10 });
  for (const x of ["t1", "t2", "t3", "t4", "p1", "p2"]) m.live.stages[x] = { s: T - 300, e: T - 299 };
  m.live.dials.oven = { t: 180 };
  m = applyOps(m, startOps(m, "p3", T - 35));
  assert.match(statusLine(m, T - 30), /^Running 25 min behind for 14:00\. Potatoes comes out at 14:15\./);
  assert.match(replanSummary(m, plan(m, { now: T - 30 }), T - 30), /^Dinner moves 25 min later, to 14:25 because Potatoes is still on "Roast"\./);
  const off = (now) => { const a = agenda(m, now); return ["due", "next"].filter((k) => a[k].some((r) => r.oven?.kind === "off")); };
  assert.deepEqual([off(T + 14.5), off(T + 20)], [["next"], ["next"]]);
  m = applyOps(m, doneOps(m, "p3", T + 21));
  assert.deepEqual(off(T + 21), ["due"]);
});

test("a re-plan in a few sentences: how far, why, and what suffers", () => {
  const m = meal();
  const now = when(m, "t2") + 40;
  const p = plan(m, { now });
  const text = replanSummary(m, p, now);
  assert.match(text, /^Dinner moves \d+ min later, to 14:\d\d because Turkey: /);
  assert.match(text, /Turkey: Roast now starts at \d\d:\d\d\./);
  assert.equal(replanSummary(m, m.schedule, when(m, "t1") - 5), "Dinner stays at 14:00.");
});

test("Claude is told what the scheduler knows", () => {
  const m = meal({ busy: { w: { id: "w", name: "church", from: "09:00", to: "09:30", who: "" } } });
  m.dishes.p.stages[2].after = "t2";
  m.live.dials.oven = { t: 160 };
  m.schedule.late = { p: 5 };
  const text = mealText(m, T - 300);
  for (const s of ["[resource_id oven]", "now set to 160C fan", "takes 15 min to heat up", "give or take 10", "after_stage_id t2", "expected 5 min late", "church", "check before it's done: 75C", "dishing up"]) assert.ok(text.includes(s), s);
  assert.equal(changeText(m, { type: "remove_dish", dish_id: "p", applied: true }), "[Proposed, applied: remove Potatoes]");
  assert.match(changeText(m, { type: "dish", dish_id: "p", name: "Spuds", ready_before: 0, stages: [{ name: "Roast", minutes: 40, uses: "oven", temp_fan_c: 200 }] }), /not applied: change Spuds .*Roast 40 min oven 200C/);
});

test("Claude is told what each dish's recipe says, with the amounts the page shows, and what's on the shopping list", () => {
  const m = meal();
  m.guests = 6;
  m.dishes.p.recipe = { yields: "Serves 4", about: "Gran's.", ingredients: ["1kg potatoes", "Salt"], method: ["Parboil for 8 minutes.", "Roast until crisp."] };
  m.dishes.p.stages[0].how = ["Peel them thinly."];
  const text = mealText(m, T - 300);
  for (const s of ["Recipe for Potatoes. It makes Serves 4. This meal is for 6.", "About it: Gran's.", "- 1kg potatoes (for 6: 1.5kg potatoes)", "- Salt\n", "2. Roast until crisp.", "how: Peel them thinly.", "Shopping list:\n"]) assert.ok(text.includes(s), s);
  assert.ok(text.indexOf("Recipe for Potatoes") > text.indexOf("Dish Potatoes"));
  const brief = mealText(m, T - 300, { full: false });
  for (const s of ["Recipe for", "how:", "Shopping list"]) assert.ok(!brief.includes(s), s);
  m.dishes.p.recipe = recipeFromAi({ given: false, yields: "Serves 4", ingredients: ["1kg swede"], method: ["Roast."] }, m.dishes.p.recipe);
  assert.match(mealText(m, T - 300), /changed by you from the cook's own[^]*1kg swede[^]*The cook's own recipe, before that[^]*1kg potatoes/);
});

test("whether to scale a recipe is decided a dish at a time, and everything goes by it", () => {
  const m = meal();
  m.guests = 8;
  const d = m.dishes.p = { ...m.dishes.p, recipe: { yields: "Serves 4", ingredients: ["100g butter"], method: ["Melt it."] } };
  const said = () => mealText(m, T - 300), buy = () => shoppingList(m).find((r) => r.name === "butter").amount;
  assert.match(said(), /hasn't said whether to scale it[^]*100g butter \(for 8: 200g butter\)/);
  assert.deepEqual([recipeFor(d, 8).differs, madeFor(d, 8), buy()], [true, 8, "200 g"]);
  d.amounts = "own";
  assert.match(said(), /decided not to scale this one[^]*- 100g butter\n/);
  assert.deepEqual([recipeFor(d, 8).differs, madeFor(d, 8), buy()], [true, 4, "100 g"]);
  d.amounts = "all";
  assert.match(said(), /decided to scale it: use the amounts for 8/);
  assert.deepEqual([amountsFor(d, 4, 8), amountsFor(d, 8, 8), amountsFor(d, 12, 8), amountsFor(d, 0, 8), amountsFor({ ...d, amounts: "own" }, 8, 8), amountsFor(d, 4, 4)], ["own", "", "", "", "all", ""]);

  // notes don't change when the number does, so they're found out
  const sid = d.stages[0].id, after = applyOps(m, notesOps(d, { [sid]: ["Melt 200g butter."] }, 8)).dishes.p;
  assert.deepEqual([after.stages[0].how, after.notesFor, notesOff(after, 8), notesOff(after, 10), notesOff({ ...after, amounts: "own" }, 8)], [["Melt 200g butter."], 8, null, { was: 8, is: 10 }, { was: 8, is: 4 }]);
  assert.equal(applyOps({ dishes: { p: after } }, notesOps(after, { [sid]: ["Melt it."] }, 0)).dishes.p.notesFor, undefined);
  const kept = unbundle(bundle({ m: { kind: "meal", serveAt: "2026-12-25T14:00", ...m, dishes: { p: after } } })).meals[0].dishes.p;
  assert.deepEqual([kept.amounts, kept.notesFor], ["all", 8]);
  assert.match(changeText(m, { type: "notes", dish_id: "p", made_for: 4, notes: [{ stage_id: sid, steps: ["Melt 100g."] }] }), /notes for Potatoes, with amounts for 4: Melt 100g/);
});

test("something to do once, partway through, rings once; what Claude suggests is added only where it's missing", () => {
  assert.deepEqual(onceFrom("30: Take the foil off.\n- 45 min: baste\nno time\n"), [{ at: 30, text: "Take the foil off" }, { at: 45, text: "baste" }]);
  const st = { min: 60, every: 30, everyText: "turn" }, list = onceFrom("29: Turn it\n20: Foil off\n21: Foil off again\n59: Too late\n0: Too soon");
  assert.deepEqual(newOnce(st, list), [{ at: 20, text: "Foil off" }]);
  assert.deepEqual(newOnce({ ...st, once: [{ at: 20, text: "x" }] }, list), []);
  let m = meal();
  const roast = m.dishes.p.stages.find((s) => s.name === "Roast");
  const was = stampOf(m), notes = m.dishes.p.stages[0].how;
  m.dishes.p.notesFor = 4;
  m = applyOps(m, notesOps(m.dishes.p, {}, 0, { [roast.id]: [{ at: 20, text: "Turn them" }] }));
  assert.deepEqual([m.dishes.p.stages[0].how, m.dishes.p.notesFor], [notes, 4], "only a reminder: the notes are as they were");
  assert.equal(stampOf(m) === was, true, "mid-cook, it isn't a reason to adjust the plan");
  assert.notEqual(stampOf({ ...m, live: null }), stampOf({ ...m, live: null, dishes: { ...m.dishes, p: { ...m.dishes.p, stages: m.dishes.p.stages.map(({ once: _, ...s }) => s) } } }));
  const s = when(m, roast.id);
  m = applyOps(m, startOps(m, roast.id, s));
  const rings = alerts(m, s, null).filter((a) => a.title === "Potatoes: Turn them");
  assert.deepEqual(rings.map((a) => a.at / 60000 - s), [20]);
  assert.match(mealText(m, s), /reminder once, 20 min in: Turn them/);
  const kept = unbundle(bundle({ m: { kind: "meal", serveAt: "2026-12-25T14:00", ...m } })).meals[0].dishes.p.stages.find((x) => x.id === roast.id);
  assert.deepEqual(kept.once, [{ at: 20, text: "Turn them" }]);
  const ai = (o) => dishFromAi({ name: "Potatoes", stages: [{ id: roast.id, name: "Roast", minutes: 50, uses: "oven", ...o }] }, m, m.dishes.p).stages[0].once;
  assert.deepEqual([ai({}), ai({ remind_once: "10: Shake" }), ai({ remind_once: "" })], [[{ at: 20, text: "Turn them" }], [{ at: 10, text: "Shake" }], undefined]);
});

test("a reminder that has rung waits until it's dealt with, or its stage is", () => {
  let m = meal();
  Object.assign(m.dishes.t.stages[1], { every: 30, everyText: "baste", once: [{ at: 45, text: "foil off" }, { at: 45, text: "add the <sage>" }] });
  const s = when(m, "t2"), due = (now) => nudgesDue(m, now).map((x) => x.nudge.text), did = (text, now) => { m = applyOps(m, nudgeOps("t2", nudgesDue(m, now).find((x) => x.nudge.text === text).nudge.key, now)); };
  assert.deepEqual(due(s + 50), [], "not started");
  m = applyOps(m, startOps(m, "t2", s));
  assert.deepEqual(due(s + 29), []);
  assert.deepEqual(due(s + 46), ["baste", "foil off", "add the <sage>"]);
  assert.deepEqual(agenda(m, s + 46).due.filter((r) => r.nudge).map((r) => r.t - s), [30, 45, 45]);
  assert.match(statusLine(m, s + 31), /To do now:.*Turkey: baste/);
  const rings = JSON.stringify(alerts(m, s + 46)), was = stampOf(m);
  did("foil off", s + 46);
  assert.equal(stampOf(m), was, "nor a reason to adjust the plan");
  assert.deepEqual(due(s + 47), ["baste", "add the <sage>"], "two at the same minute are done one at a time");
  assert.equal(JSON.stringify(alerts(m, s + 46)), rings, "it changes nothing that's still to ring");
  did("add the <sage>", s + 47);
  assert.deepEqual(nudgesDue(m, s + 95).map((x) => x.t - s), [90], "one that repeats is there once, the latest time");
  did("baste", s + 95);
  assert.deepEqual([due(s + 96), due(s + 121)], [[], ["baste"]], "and comes back next time");
  assert.deepEqual(due(s + 200).length, 1, "over time, but not out yet");
  const done = applyOps(m, doneOps(m, "t2", s + 121));
  assert.deepEqual(nudgesDue(done, s + 122), []);
  // started by mistake, and again later: what was done the first time isn't done now
  m = applyOps(m, undoOps(m, "t2"));
  m = applyOps(m, startOps(m, "t2", s + 130));
  assert.deepEqual(due(s + 176), ["baste", "foil off", "add the <sage>"]);
});

test("Claude's look at how long a stage takes only ever makes it longer", () => {
  assert.deepEqual([14, 6, 7, 5, 0, undefined, "x", 500].map((n) => longer({ min: 6 }, n)), [14, 0, 0, 0, 0, 0, 0, 0]);
});

test("a recipe from Claude is kept with its dish, and never costs the cook their own", () => {
  const ai = (o) => ({ given: false, yields: "Serves 4", ingredients: ["100g oat spread"], method: ["Mix."], ...o });
  const none = { given: false, yields: "", ingredients: [], method: [] };
  const own = { id: "r1", url: "https://nimblist.app/recipes/r1", yields: "A big tin", feeds: 8, ingredients: ["100g butter"], method: ["Mix."] };
  assert.equal(recipeFromAi(none, own), own);
  assert.equal(recipeFromAi(undefined, own), own);
  assert.equal(recipeFromAi(none, undefined), undefined);
  assert.equal(recipeFromAi(ai({ ingredients: ["100g butter"] }), own), own, "the same again isn't a change");
  assert.deepEqual(recipeFromAi(ai({ given: true }), undefined), { yields: "Serves 4", ingredients: ["100g oat spread"], method: ["Mix."] });
  assert.equal(recipeFromAi(ai(), undefined).ai, true);
  const once = recipeFromAi(ai({ method: [] }), own);
  assert.deepEqual([once.ai, once.url, once.method, once.feeds, once.original], [true, own.url, ["Mix."], undefined, own]);
  assert.equal(recipeFromAi(ai({ yields: "" }), own).feeds, 8);
  assert.deepEqual(recipeFromAi(ai({ ingredients: ["100g lard"] }), once).original, own, "changed twice, it's still the cook's own that's kept");
  assert.equal(recipeFromAi(ai({ ingredients: ["100g lard"] }), recipeFromAi(ai(), undefined)).original, undefined);

  const m = meal();
  m.dishes.p.recipe = own;
  Object.assign(m.dishes.p, { contains: ["dairy"], some: ["dairy"] });
  const d = dishFromAi({ name: "Potatoes", contains: [], recipe: ai(), stages: [{ id: "p1", name: "Peel", minutes: 20, uses: "none" }] }, m, m.dishes.p);
  assert.deepEqual([d.recipe.ingredients, d.recipe.original.ingredients, d.some], [["100g oat spread"], ["100g butter"], []]);
  const swap = recipeChange(m.dishes.p, { contains: [], recipe: ai() });
  assert.deepEqual([swap.stages, swap.recipe, swap.some], [m.dishes.p.stages, d.recipe, []], "only the recipe, so the plan can't move");
  m.dishes.p = d;
  const kept = unbundle(bundle({ m: { kind: "meal", serveAt: "2026-12-25T14:00", ...m } })).meals[0].dishes.p.recipe;
  assert.deepEqual([kept.ai, kept.original.ingredients, kept.original.feeds], [true, ["100g butter"], 8]);
  assert.match(changeText(m, { type: "shopping", items: ["foil"] }), /not applied: add to the shopping list: foil/);
  assert.match(changeText(m, { type: "recipe", dish_id: "p", recipe: ai() }), /change the recipe for Potatoes: 100g oat spread; Mix\./);
});

test("afterwards: what really happened, and what took longer than it was given", () => {
  let m = meal();
  const s = when(m, "p2");
  m = applyOps(m, startOps(m, "p2", s));
  m = applyOps(m, startOps(m, "p3", s + 16));
  m = applyOps(m, doneOps(m, "p3", s + 16 + 70));
  m.live.served = T + 20;
  m.cooked = record(m, T + 60);
  assert.deepEqual([m.cooked.target, m.cooked.served, m.cooked.stages.p3.e - m.cooked.stages.p3.s], [T, T + 20, 70]);
  assert.deepEqual(surprises(m).map((x) => [x.st.name, x.was, x.took]), [["Roast", 50, 70]]);   // not the one-minute difference, nor what was ticked off unstarted
  assert.match(mealText({ ...m, live: null }, T + 60), /served at 14:20/);
});

test("checks: a dish added before they existed gets the library's, unless it's been cleared", () => {
  const roast = { name: "Roast", uses: "oven" };
  assert.equal(checkOf({ lib: "turkey" }, roast).temp, 75);
  assert.equal(checkOf({ lib: "turkey" }, { ...roast, check: null }), null);
  assert.equal(checkOf({}, roast), null);
});

test("words are safe on the page and natural out loud", () => {
  assert.equal(esc(`<b a="1">'&`), "&lt;b a=&quot;1&quot;&gt;&#39;&amp;");
  assert.equal(spoken("Turn on Main oven: 180°C"), "Turn on Main oven, 180 degrees");
  assert.equal(spoken("Still waiting: Peas: Boil, due 12:40"), "Still waiting, Peas, Boil, due 12:40");
});

test("quick edits to names leave the plan's stamp alone", () => {
  const m = meal();
  assert.equal(stampOf(applyOps(m, [{ p: ["name"], v: "Other" }, { p: ["resources", "oven", "name"], v: "Aga" }])), m.schedule.of);
});

test("what a stage needs, on one line", () => {
  const m = meal({ cooks: 2, names: { 1: "Sam", 2: "Alex" } });
  assert.equal(needsText(m, oven("a", "Roast", 50, 180, { space: 2 })), "Oven, 180°C fan, 2 shelves");
  assert.equal(needsText(m, oven("a", "Roast", 50, 180, { uses: "res:oven", ahead: "eve" })), "Main oven, 180°C fan, 1 shelf, the evening before");
  assert.equal(needsText(m, st("a", "Fry", 5, { uses: "hob", space: 1, hands: true, who: "-2" })), "Hob, 1 ring, hands-on, anyone but Alex");
  assert.equal(needsText(m, st("a", "Peel", 5, { hands: true, who: "1" })), "Hands-on, Sam");
  assert.equal(needsText(m, st("a", "Rest", 5)), "Just time, nothing to do");
  assert.equal(needsText(m, st("a", "Bake", 5, { uses: "res:gone" })), "Removed equipment");
});

test("days away go by the calendar", () => {
  const now = toMin("2026-12-24T23:50");
  assert.deepEqual(["2026-12-24T01:00", "2026-12-25T00:10", "2026-12-27T14:00", "2026-12-23T23:00", "2026-12-14T14:00"].map((t) => daysAway(toMin(t), now)),
    ["today", "tomorrow", "in 3 days", "yesterday", "10 days ago"]);
  assert.equal(daysAway(toMin("2026-03-30T14:00"), toMin("2026-03-28T14:00")), "in 2 days");      // over a change of clocks
});

test("the run sheet drops only what goes without saying", () => {
  const m = meal();
  const s = plan(m);
  const all = runSheet(m, s), tidy = tidyRows(all, s.items);
  const ends = tidy.filter((r) => r.type === "end").flatMap((r) => r.all || [r]);
  // the turkey's rest starts as it comes out, so only the potatoes' roast is said to finish
  for (const r of all.filter((x) => x.type === "end")) assert.equal(ends.some((x) => x.stage.id === r.stage.id), !(r.next && s.items[r.next.id].s === r.t), r.stage.id);
  assert.deepEqual(tidy.filter((r) => r.type !== "end"), all.filter((r) => r.type !== "end"));
  const two = [{ type: "end", t: 5, stage: { id: "a" } }, { type: "end", t: 5, stage: { id: "b" } }, { type: "end", t: 6, stage: { id: "c" } }];
  assert.deepEqual(tidyRows(two, {}).map((r) => (r.all || [r]).map((x) => x.stage.id)), [["a", "b"], ["c"]]);
});

test("times and temperatures in a recipe's words", () => {
  for (const [s, min] of [["for 1 hour 20 minutes", 80], ["35-40 mins", 40], ["1½ hours", 90], ["½ hour", 30], ["2 to 2½ hours", 150], ["1.5 hours", 90], ["until golden", 0]]) assert.equal(minutesIn(s), min, s);
  for (const [s, min] of [["for an hour", 60], ["half an hour", 30], ["an hour and a half", 90], ["one and a half hours", 90], ["three-quarters of an hour", 45], ["a couple of minutes", 2], ["a minute or two", 2], ["for five minutes", 5], ["two to three minutes", 3], ["4–4½ hours", 270],
    ["1/2 hour", 30], ["1 1/2 hours", 90], ["1 and 1/2 hours", 90], ["1/4 hour", 15], ["1/2 an hour", 30], ["3/4 of an hour", 45], ["½ an hour", 30], ["2 1/2 to 3 hours", 180], ["1 or 1 1/2 hours", 90],
    ["add 1/2 the stock for 10 minutes", 10], ["10 minutes on each side", 20], ["soak for 3 days", 4320], ["it keeps for 3 days", 0], ["2 onions", 0]]) assert.equal(minutesIn(s), min, s);
  for (const [s, c] of [["200C/180C fan/gas 6", 180], ["200°C (fan 180°C)", 180], ["180°C fan", 180], ["200°C/fan 170°C/gas 6", 170], ["200°C", 180], ["350°F", 155], ["gas mark 6", 180], ["gas 4", 160], ["until it's 75°C inside", 0]]) assert.equal(fanTemp(s), c, s);
});

const recipe = (instructions, o = {}) => ({ id: "r", url: "https://nimblist.app/recipes/r", title: "Pie", yields: "4 servings", minutes: 0, ingredients: ["1 onion"], instructions, ...o });
const read = (r) => { const { dish, comment } = dishFromRecipe(r, { guests: 8, dishes: {} }); return { comment, dish, stages: dish.stages.map((s) => [s.name, s.min, s.uses, s.temp]) }; };

test("a Nimblist recipe becomes stages, in the order of its method, with the recipe kept", () => {
  const { stages, dish, comment } = read(recipe("1. Heat the oven to 200C/180C fan/gas 6.\n2. Fry the onion for 5-10 minutes. Simmer for 20 minutes, stirring every 5 minutes.\n3. Bake for 35-40 minutes. Leave to rest for 5 minutes.", { minutes: 100 }));
  assert.deepEqual(stages, [["Prepare", 25, "", 0], ["Fry", 10, "hob", 0], ["Simmer", 20, "hob", 0], ["Bake", 40, "oven", 180], ["Rest", 5, "", 0]]);
  assert.deepEqual([dish.stages[0].hands, dish.stages[1].hands, dish.stages[3].hands], [true, true, false]);
  assert.equal(dish.recipe.method.length, 3);
  assert.match(comment, /Check them.*4 servings, and you're 8/);
  const m = meal();
  m.dishes[dish.id] = dish;
  assert.deepEqual(dish.stages.filter((s) => !plan(m).items[s.id]), []);
  // saved for next time, it still has its recipe
  assert.deepEqual(dishFrom({ ...dish, mine: true }, m).recipe, dish.recipe);
});

test("a recipe is never read as quicker than it says without saying so", () => {
  assert.deepEqual(read(recipe("Roast at 220C for 20 minutes, then turn down to 180C and cook for 1 hour 30 minutes.")).stages.slice(1), [["Roast", 20, "oven", 200], ["Cook in the oven", 90, "oven", 160]]);
  const weight = read(recipe("Roast the beef for 20 minutes per 500g. Rest for 20 minutes."));
  assert.deepEqual(weight.stages.slice(1), [["Rest", 20, "", 0]]);
  assert.match(weight.comment, /by weight/);
  assert.match(read(recipe("Bake for 40 minutes.", { minutes: 240 })).comment, /4 h in all, but these come to 1 h 40 min/);
  assert.deepEqual(read(recipe("<ol><li>Boil for 5 minutes</li><li>Bake for <b>20 minutes</b> at 180C</li></ol>")).dish.recipe.method, ["Boil for 5 minutes", "Bake for 20 minutes at 180C"]);
  const none = read(recipe("Mix it all together.", { minutes: 45 }));
  assert.deepEqual(none.stages, [["Make", 45, "", 0]]);
  assert.match(none.comment, /no cooking times/);
  assert.equal(read(recipe("", { ingredients: null, yields: "" })).stages.length, 1);
});

test("a default kitchen carries over what isn't about one day", () => {
  const m = meal({ cooks: 2, names: { 1: "Sam", 2: "", 3: "Gone" }, busy: { b: { id: "b", name: "Church", from: "10:00", to: "11:00" } } });
  const k = kitchenOf(m);
  assert.deepEqual(Object.keys(k).sort(), ["breather", "cooks", "dishUp", "nag", "names", "notBefore", "resources"]);
  assert.deepEqual(k.names, { 1: "Sam" });
  k.resources.oven.capacity = 1;
  assert.equal(m.resources.oven.capacity, 3);
  assert.ok(sameKitchen(m, { ...m, busy: {}, names: { 1: "Sam" }, dishes: {} }));
  assert.ok(!sameKitchen(m, k));
  assert.ok(!sameKitchen(m, { ...m, cooks: 1 }));
});

test("swapping a meal's kitchen keeps what each stage uses, as far as it can", () => {
  const two = (a, b) => ({ [a]: { id: a, name: "Main oven", kind: "oven", capacity: 3, order: 1 }, [b]: { id: b, name: "Top oven", kind: "oven", capacity: 1, order: 2 } });
  const m = meal({ resources: two("o1", "o2") });
  m.dishes = { d: { id: "d", name: "Pie", order: 1, readyBefore: 0, stages: [oven("a", "Bake", 30, 180, { uses: "res:o2" }), oven("b", "Brown", 5, 200)] } };
  const uses = (resources) => applyOps(m, kitchenOps(m, { cooks: 1, resources })).dishes.d.stages.map((s) => s.uses);
  assert.deepEqual(uses(two("x1", "x2")), ["res:x2", "oven"]);
  assert.deepEqual(uses(two("o1", "o2")), ["res:o2", "oven"]);
  assert.deepEqual(uses({ x: { id: "x", name: "Range", kind: "oven", capacity: 2, order: 1 } }), ["oven", "oven"]);
  const after = applyOps(m, kitchenOps(m, { cooks: 1, resources: two("x1", "x2") }));
  assert.equal(plan(after).items.a.res, "x2");
});

test("a recipe's wording, as people really write it", () => {
  const stages = (t, o) => read(recipe(t, o)).stages.slice(1);
  assert.deepEqual(stages("Preheat the oven to 200°C/Gas 6. Cook for about 20 minutes, turning once."), [["Cook in the oven", 20, "oven", 180]]);
  assert.deepEqual(stages("Preheat the oven to 140ºC/Fan 120ºC. Bake in the centre of the preheated oven for 4–4½ hours. Check after 2 hours."), [["Bake", 270, "oven", 120]]);
  assert.deepEqual(stages("Roast at 200C fan for 25 minutes. When the 25 minutes are up, take the tin from the oven and add the naan. Return to the oven for 8 minutes."), [["Roast", 25, "oven", 200], ["Cook in the oven", 8, "oven", 200]]);
  assert.deepEqual(stages("Heat oven to 220C/200C fan/gas 7 and cook for 25-30 mins. Or use a slow cooker. Cover and cook on High for 4-5 hours."), [["Cook in the oven", 30, "oven", 200]]);
  assert.deepEqual(stages("Bake at 160C fan for an hour. Turn it up for the last 5 minutes. Remove from the oven and leave to cool for 10 minutes."), [["Bake", 60, "oven", 160], ["Cool", 10, "", 0]]);
  assert.deepEqual(stages("Heat the oven to 180C fan. Transfer to the oven and cook\nuncovered, for 45 minutes."), [["Cook in the oven", 45, "oven", 180]]);
  assert.deepEqual(stages("Cook the onions over a gentle heat for 20 mins."), [["Cook", 20, "hob", 0]]);
  assert.deepEqual(stages("Add the garlic and chilli and cook for 2 minutes."), [["Cook", 2, "hob", 0]]);
  assert.deepEqual(stages("Bake at 200C fan for 15 mins. Put the tin on the hob for a few minutes. Pour in the batter and cook for 25-30 mins, until risen and golden."), [["Bake", 15, "oven", 200], ["Cook", 3, "hob", 0], ["Cook in the oven", 30, "oven", 200]]);
  assert.deepEqual(stages("Take the cheese out of the fridge an hour before you want it."), []);
  assert.deepEqual(stages("Leave to dry for 6 hours."), [["Dry", 360, "", 0]]);
  assert.match(read(recipe("Heat the oven to 180C. Fry the onion for 5 minutes. Put it all in the oven until golden.")).comment, /no time in it could be read/);
});

test("putting a time right: when it really started, and when it will finish", () => {
  let m = meal();
  const now = when(m, "t2") + 5;
  m = applyOps(m, startOps(m, "t2", now));
  m = applyOps(m, adjustOps(m, "t2", now, { start: now - 20 }));
  assert.deepEqual([liveStages(m, now).t2.s, liveStages(m, now).t2.e], [now - 20, now + 160]);
  m = applyOps(m, adjustOps(m, "t2", now, { end: now + 12 }));
  assert.deepEqual([liveStages(m, now).t2.s, liveStages(m, now).t2.e], [now - 20, now + 12]);
  assert.equal(alerts(m, now).find((a) => a.id === "t2-end").at / 60000, now + 12);
  m = applyOps(m, extendOps(m, "t2", now, 5));
  assert.equal(liveStages(m, now).t2.e, now + 17);
});

test("the oven's changes are kept, and the last of them can be undone", () => {
  let m = meal();
  m = applyOps(m, dialLogOps(m, "oven", 160, 100, "a"));
  m = applyOps(m, dialLogOps(m, "oven", 180, 200, "b"));
  assert.deepEqual(agenda(m, T - 300).done.filter((r) => r.log).map((r) => [r.log.t, r.log.was?.t]), [[180, 160], [160, undefined]]);
  const first = applyOps(m, undoDialOps(m, "a"));
  assert.equal(first.live.dials.oven.t, 180, "what's been changed since stays");
  m = applyOps(m, undoDialOps(m, "b"));
  assert.equal(m.live.dials.oven.t, 160);
  m = applyOps(m, undoDialOps(m, "a"));
  assert.deepEqual([m.live.dials, m.live.log], [{}, {}]);
});

test("stopped for now and carried on: nothing's lost, and food goes on cooking", () => {
  let m = meal();
  const s = when(m, "t2");
  m = applyOps(m, startOps(m, "t2", s));
  m = applyOps(m, dialLogOps(m, "oven", 160, s, "a"));
  const live = structuredClone(m.live);
  // dinner's been moved, and that's what it comes back to
  m.schedule = plan({ ...m, serveAt: "2026-12-25T14:00" }, { now: s + 70 });
  const moved = structuredClone(m.schedule);
  m = applyOps(m, pauseOps(m, s + 70));
  assert.equal(m.live, null);
  assert.deepEqual({ ...keptPlan(m), of: 0 }, { ...moved, of: 0 });
  assert.equal(liveStages(m, s + 60).t2.state, "running");
  const p = plan(m);
  assert.deepEqual([p.items.t2.s, p.items.t2.e], [s, s + 180]);
  assert.equal(keptPlan({ ...m, serveAt: "2026-12-25T15:00" }), null, "unless something's been changed since");
  const next = applyOps(m, resumeOps(m, s + 70 + 600));
  assert.deepEqual(next.live.dials, {}, "a night later, nothing's assumed about the oven");
  m = applyOps(m, resumeOps(m, s + 80));
  assert.deepEqual([m.live, m.paused, m.schedule], [live, undefined, moved]);
  assert.equal(m.schedule.of, stampOf(m));
});

test("ticked off early, asked about when cooking starts, and done from then on", () => {
  let m = { ...meal(), live: null };
  m.dishes.p.stages[0].ahead = "eve";
  m.dishes.p.stages[0].maxWait = 1440;
  m.schedule = plan(m);
  const eve = when(m, "p1"), morning = T - 330;
  assert.deepEqual(missed(m, eve - 10), []);
  assert.deepEqual(missed(m, morning).map((x) => x.st.id), ["p1"]);
  const ticked = applyOps(m, earlyOps(m, "p1", eve + 15));
  assert.deepEqual(missed(ticked, morning), []);
  assert.deepEqual(applyOps(ticked, undoEarlyOps(ticked, "p1")).early, {});
  const on = applyOps(ticked, beginOps(ticked, morning));
  assert.equal(liveStages(on, morning).p1.state, "done");
  const asked = applyOps(m, beginOps(m, morning, ["p1"]));
  assert.deepEqual([asked.live.stages.p1.e, asked.live.target], [eve + 15, T]);
  assert.deepEqual(missed(m, when(m, "t1") + 90).map((x) => x.st.id), ["p1"], "what's late today is just late");
  assert.equal(statusLine({ ...asked, live: { ...asked.live, dials: {} } }, morning).slice(0, 7), "On time");
});

test("a thermometer's readings: an estimate that leans late, or none at all", () => {
  const at = (...list) => list.map(([m, t]) => ({ at: m, t }));
  assert.equal(estimate(at([0, 40]), 75), null, "one isn't enough");
  assert.deepEqual(estimate(at([0, 40], [30, 58]), 75), { at: 60, by: 70, again: 50 });
  assert.deepEqual(estimate(at([0, 40], [30, 76]), 75), { reached: true });
  for (const bad of [at([0, 60], [30, 58]), at([0, 50], [30, 50]), at([0, 50], [3, 52]), at([0, 50], [60, 51]), []]) assert.equal(estimate(bad, 75), null);
  let m = meal();
  const s = when(m, "t2");
  m = applyOps(m, startOps(m, "t2", s));
  m = applyOps(m, readingOps(m, "t2", 40, s + 60, "a"));
  m = applyOps(m, readingOps(m, "t2", 58, s + 90, "b"));
  assert.deepEqual(readings(m, "t2").map((x) => x.t), [40, 58]);
  assert.equal(liveStages(m, s + 90).t2.e, s + 180, "a reading changes nothing by itself");
  const { list } = readActions(m, [{ type: "reading", stage_id: "t2", temp_c: 63 }], s + 100, id);
  assert.equal(list[0].text, "Turkey: 63°C inside");
  m = applyOps(m, doneOps(m, "t2", s + 185));
  assert.deepEqual(record(m, s + 200).stages.t2.temps.map((x) => x.t), [40, 58]);
});

test("buttons on a notification: what they'd do, worked out before they're pressed", () => {
  let m = meal({ nag: 5 });
  const s = when(m, "t2"), words = {};
  const make = (mm, now, old) => withActs(mm, alerts(mm, now, words), now, words, (d, st) => !!checkOf(d, st), id, old);
  m = applyOps(m, startOps(m, "t1", s - 15));
  let list = make(m, s - 14);
  const start = list.find((a) => a.id === "t2-start"), [act] = start.acts;
  assert.ok(start.token && act.label === "Started");
  assert.deepEqual(act.ops.at(-1), { p: ["live", "stages", "t2"], v: { s: "$now", res: "oven" } });
  assert.equal(act.ops[0].v.e, "$now", "seasoning it is over");
  assert.ok(act.drop.includes("t2-start") && act.drop.includes("t2-start-2"));
  assert.equal(act.then.find((a) => a.id === "t2-end").in, 180 * 60000);
  assert.equal(make(m, s - 13, list).find((a) => a.id === "t2-start").token, start.token, "the same one, so a sent notification still works");
  // the roast can't be called done from a notification: only given longer
  m = applyOps(m, startOps(m, "t2", s));
  list = make(m, s + 170);
  assert.deepEqual(list.find((a) => a.id === "t2-end").acts.map((x) => x.label), ["+10 min"]);
  // asked again five minutes later, it's still counted from when the time was up
  assert.deepEqual(list.find((a) => a.id === "t2-end-2").acts[0].ops[0].v.ext, { $more: [0, s + 180, 10] });
  assert.equal(list.find((a) => a.id === "t2-end-2").acts[0].then.find((a) => a.id === "t2-end").in, 10 * 60000);
  assert.deepEqual(list.find((a) => a.id === "t2-end").acts[0].ops, [{ p: ["live", "stages", "t2"], v: { s, res: "oven", ext: { $more: [0, s + 180, 10] } } }]);
  assert.ok(!list.some((a) => a.id === "t3-start"), "resting starts by itself");
});

test("carving can't be called started from a notification while the roast hasn't been checked", () => {
  const m = meal({ nag: 5 });                         // nobody tapped Start on the roast
  const now = when(m, "t4") - 5;
  const list = withActs(m, alerts(m, now, {}), now, {}, (d, st) => !!checkOf(d, st), id);
  assert.ok(list.some((a) => a.id === "t4-start") && !list.find((a) => a.id === "t4-start").acts);
});

test("two phones: neither's first tick wipes the other's, and planning can't undo cooking", () => {
  const m = { ...meal(), live: null };
  const [a, b] = [earlyOps(m, "t1", 100), earlyOps(m, "p1", 200)];
  assert.deepEqual(Object.keys(applyOps(m, [...a, ...b]).early).sort(), ["p1", "t1"]);
  let live = applyOps(m, beginOps(m, T - 400));
  live = applyOps(live, [...readingOps(live, "t2", 40, 1, "x"), ...readingOps(live, "t2", 50, 2, "y"), ...dialLogOps(live, "oven", 160, 1, "d1"), ...dialLogOps(live, "oven", 180, 2, "d2")]);
  assert.deepEqual([Object.keys(live.live.temps.t2), Object.keys(live.live.log)], [["x", "y"], ["d1", "d2"]]);
  // B was offline, ticked a job off, and its plan arrives while A is cooking
  live.schedule.serve = T + 65;
  const late = applyOps(live, [...b, { p: ["schedule"], v: { serve: T }, idle: true }]);
  assert.deepEqual([late.schedule.serve, late.live.stages.p1], [T + 65, undefined]);
  const put = applyOps(late, lateTicks(late));
  assert.deepEqual([put.live.stages.p1, put.early], [{ s: 200, e: 200 }, {}]);
  // starting again from the beginning still knows what was done before the first time
  const ticked = applyOps(m, a), begun = applyOps(ticked, beginOps(ticked, 300)), stopped = applyOps(begun, pauseOps(begun, 400));
  assert.deepEqual(Object.keys(applyOps(stopped, startOverOps(stopped)).early), ["t1"]);
});

test("as soon as possible: worked out from now, kept for a few minutes, and never over a time somebody has chosen", () => {
  const now = T - 1000;
  let m = { ...meal(), live: null, asap: now, schedule: null };
  m = applyOps(m, asapOps(m, now));
  m.schedule = plan(m);
  assert.equal(m.schedule.serve, toMin(m.serveAt));
  assert.ok(Math.min(...Object.values(m.schedule.items).map((i) => i.s)) >= now);
  assert.deepEqual(asapOps(m, now + 4), []);
  const later = asapOps(m, now + 20);
  assert.equal(toMin(applyOps(m, later).serveAt), toMin(m.serveAt) + 20);
  const { asap: _, ...chosen } = m;
  assert.deepEqual(applyOps({ ...chosen, serveAt: SERVE }, later), { ...chosen, serveAt: SERVE });
  const live = { ...m, live: { stages: {} } };
  assert.deepEqual(applyOps(live, later), live);
  assert.deepEqual(asapOps(live, now + 20), []);
  // another change is fitted in from the same minute, so that every device gets the same
  assert.equal(asapOps({ ...m, cooks: 2 }, now + 3)[0].v, now);
});

test("starting to cook a meal that's as soon as possible gives it a time, from then", () => {
  const now = T - 1000;
  let m = { ...meal(), live: null, asap: now, schedule: null };
  m = applyOps(m, asapOps(m, now));
  m.schedule = plan(m);
  const was = toMin(m.serveAt), on = applyOps(m, beginOps(m, now + 42.5));
  assert.equal(on.asap, undefined);
  assert.equal(toMin(on.serveAt), was + 42);
  assert.deepEqual([on.schedule.serve, on.live.target], [was + 42, was + 42]);
  assert.equal(on.schedule.of, stampOf(on), "the plan is up to date");
  assert.equal(on.live.plan.t1.s, on.schedule.items.t1.s);
});

test("dinner can be brought forward to the soonest it can be while it's being cooked", () => {
  const m = meal(), now = when(m, "t1") - 120;
  const next = applyOps(m, soonestOps(m, now)), p = plan(next, { now });
  assert.equal(p.serve, toMin(next.serveAt));
  assert.ok(p.serve <= T - 90, "most of the two hours");
});
