import test from "node:test";
import assert from "node:assert/strict";
import { plan, ovenSteps, runSheet, drift, alerts, liveStages, liveItems, toMin, CHANGEOVER, KINDS, dial, reminders,
  busyTimes, pinOf, couldGoAhead, stampOf, alertStamp, LEFTOVERS, asPlaced, earlyJobs, nextJob, planAlerts, stillFrozen, soonest, overtaken, floating, localInput } from "../site/planner.js";
import { LIBRARY, GENERIC, CATEGORIES, CONTAINS, find, turkeyMinutes, weightFor, doneChoices } from "../site/library.js";

let n = 0;
const stage = (o) => ({ id: "s" + ++n, name: "Stage", min: 30, hands: false, uses: "", space: 1, temp: 0, maxWait: 0, ...o });
const dish = (name, stages, o = {}) => ({ id: "d" + ++n, name, order: n, readyBefore: 0, stages, ...o });
const byId = (list) => Object.fromEntries(list.map((x) => [x.id, x]));
const KITCHEN = [
  { id: "oven", name: "Main oven", kind: "oven", capacity: 3, fan: true, preheat: 15, order: 1 },
  { id: "hob", name: "Hob", kind: "hob", capacity: 4, order: 2 },
  { id: "mw", name: "Microwave", kind: "microwave", capacity: 1, order: 3 },
];
const SERVE = "2026-12-25T14:00";
const T = toMin(SERVE);
// dishUp: 0 is the plan with no time to dish up; the tests about dishing up set it
const meal = (dishes, o = {}) => ({ kind: "meal", serveAt: SERVE, cooks: 1, dishUp: 0, resources: byId(KITCHEN), dishes: byId(dishes), ...o });
const fromLibrary = (key, ctx = { n: 8 }) => {
  const e = LIBRARY.find((x) => x.key === key);
  return dish(e.name, e.stages({ kg: e.kg, ...ctx }).map((s) => stage(s)), { readyBefore: e.ready || 0, ...(e.last ? { serveLast: true } : {}) });
};
const christmas = () => {
  const list = ["turkey", "roasties", "parsnips", "pigs", "stuffing", "sprouts", "redcabbage", "carrots", "gravy", "breadsauce", "cranberry", "xmaspud", "smokedsalmon"].map((k) => fromLibrary(k));
  list[8].stages[0].after = list[0].stages[1].id;
  return meal(list);
};

/** Every hard rule, checked independently of the scheduler's own code. */
function check(m, p, { floor = null } = {}) {
  const cooks = m.cooks || 1;
  const dishing = m.live?.served ? 0 : m.dishUp ?? 10;
  const told = (st, kind) => p.issues.some((i) => i.stage === st.id && i.kind === kind);
  // `st` is the stage as it was placed: with its second choice of equipment, if that's what it got
  const all = Object.values(m.dishes).flatMap((d) => d.stages.map((st, i) => ({ d, st: asPlaced(st, p.items[st.id]), i, it: p.items[st.id] })));
  const inRow = (a, b) => a.d === b.d && Math.abs(a.i - b.i) === 1;           // one dish, turned up or down: it stays in
  for (const { d, st, i, it } of all) {
    if (it.res) assert.ok(it.res === st.uses.slice(4) || m.resources[it.res].kind === st.uses, `${st.name} is in something it can't use`);
    if (it) assert.equal(it.e - it.s, m.live?.stages[st.id] ? it.e - it.s : st.min, `${st.name} is the wrong length`);
    assert.ok(it, `${d.name}/${st.name} is scheduled`);
    if (floor !== null) assert.ok(it.s >= floor || m.live?.stages[st.id], `${st.name} starts in the past`);
    if (i) assert.ok(p.items[d.stages[i - 1].id].e <= it.s, `${d.name}/${st.name} starts before the stage before it ends`);
    if (st.after) assert.ok(p.items[st.after].e <= it.s, `${st.name} ignores its dependency`);
    if (m.live?.stages[st.id]) continue;
    // food for the table is ready before dishing up starts
    if (d.serveLast) assert.ok(it.e <= p.serve - Math.min(0, d.readyBefore) + (p.late[d.id] || 0), `${st.name} finishes after serving`);
    else if (d.readyBefore >= 0 && d.readyBefore < dishing) assert.ok(it.e <= p.serve - dishing, `${st.name} runs into dishing up`);
    else if (st.hands && p.dishUp && it.cook === 1) assert.ok(it.e <= p.serve - dishing || it.s >= p.serve, `${st.name} needs the cook who's dishing up`);
    // one person per job, and the right one
    if (st.hands) {
      assert.ok(it.cook >= 1 && it.cook <= cooks, `${st.name} has a cook`);
      const who = Number(st.who) || 0;
      if (who > 0 && who <= cooks) assert.equal(it.cook, who, `${st.name} went to the wrong cook`);
      if (who < 0 && cooks > 1) assert.notEqual(it.cook, -who, `${st.name} went to the cook kept off it`);
      for (const b of all) if (b.st !== st && b.st.hands && p.items[b.st.id].cook === it.cook)
        assert.ok(b.it.e <= it.s || b.it.s >= it.e, `cook ${it.cook} has ${st.name} and ${b.st.name} at once`);
      for (const w of busyTimes(m)) if ((!w.who || Number(w.who) === it.cook) && w.s < it.e && w.e > it.s) assert.ok(told(st, "busy"), `${st.name} is during ${w.name} and nobody was told`);
    }
    else if (it.res) for (const w of busyTimes(m)) if ((!w.who || cooks === 1) && !w.early) for (const t of [it.s, it.e])
      if (w.s < t && w.e > t) assert.ok(told(st, "busy"), `${st.name} needs someone during ${w.name}`);
    // asked to be done ahead: inside the window, or reported
    const pin = (st.hands || st.uses) && pinOf(m, st);
    if (pin && !m.live && (it.s < pin.from || it.e > pin.by)) assert.ok(told(st, "pin"), `${st.name} missed its window and nobody was told`);
    const next = d.stages[i + 1];
    if (next && p.items[next.id].s - it.e > (st.maxWait || 0)) assert.ok(told(st, "wait"), `${st.name} waits too long and nobody was told`);
    // nothing goes into a cold oven: it's hot already, or there's been time since \`floor\` to heat it
    const res = m.resources[it.res];
    if (floor !== null && st.temp && KINDS[res?.kind]?.hot) {
      const set = m.live?.dials?.[res.id]?.t;
      const inside = all.some((x) => x.st.temp && x.it.res === res.id && m.live?.stages[x.st.id] && m.live.stages[x.st.id].e === undefined && Math.abs(x.st.temp - st.temp) <= 20);
      const before = d.stages[i - 1], stays = before && p.items[before.id].res === it.res && before.temp && m.live?.stages[before.id];
      if (!stays && (set ? Math.abs(set - st.temp) > 10 : !inside)) assert.ok(it.s >= floor + res.preheat, `${st.name} goes into a cold oven`);
    }
  }
  const times = [...new Set(all.map((x) => x.it.s))];
  for (const t of times) {
    const on = all.filter((x) => x.it.s <= t && x.it.e > t);
    assert.ok(on.filter((x) => x.st.hands).length <= (m.cooks || 1), "more hands-on jobs than cooks");
    for (const r of Object.values(m.resources)) {
      const here = on.filter((x) => x.it.res === r.id);
      assert.ok(here.reduce((a, x) => a + (x.st.space || 1), 0) <= r.capacity + 1e-9, `${r.name} is over capacity`);
    }
  }
  const hot = all.filter((x) => x.st.temp && x.it.res);
  for (const a of hot) for (const b of hot) {
    if (a === b || inRow(a, b) || a.it.res !== b.it.res || Math.abs(a.st.temp - b.st.temp) <= 20) continue;
    assert.ok(a.it.e + CHANGEOVER <= b.it.s || b.it.e + CHANGEOVER <= a.it.s, `${a.st.name} and ${b.st.name} share an oven at different temperatures`);
  }
}

test("a single dish finishes exactly at serving time", () => {
  const m = meal([dish("Pie", [stage({ min: 20, hands: true }), stage({ min: 40, uses: "oven", temp: 180 })])]);
  const p = plan(m);
  check(m, p);
  const [a, b] = Object.values(m.dishes)[0].stages.map((s) => p.items[s.id]);
  assert.deepEqual([a.s, a.e, b.s, b.e], [T - 60, T - 40, T - 40, T]);
  assert.deepEqual(p.issues, []);
});

test("ready before and after the meal", () => {
  const m = meal([dish("Starter", [stage()], { readyBefore: 40 }), dish("Pudding", [stage()], { readyBefore: -45 })]);
  const p = plan(m);
  const ends = Object.values(m.dishes).map((d) => p.items[d.stages[0].id].e);
  assert.deepEqual(ends, [T - 40, T + 45]);
});

test("clashing oven temperatures are separated, close ones share", () => {
  const hot = dish("Hot", [stage({ uses: "oven", temp: 220, maxWait: 60 })]);
  const cool = dish("Cool", [stage({ uses: "oven", temp: 160, maxWait: 60 })]);
  const near = dish("Near", [stage({ uses: "oven", temp: 175, maxWait: 60 })]);
  const m = meal([hot, cool, near]);
  const p = plan(m);
  check(m, p);
  assert.equal(p.items[cool.stages[0].id].e, p.items[near.stages[0].id].e);
});

test("the dish that can wait is the one that waits", () => {
  const joint = dish("Joint", [stage({ min: 60, uses: "oven", temp: 160, space: 3 }), stage({ name: "Rest", min: 20, maxWait: 60 })]);
  const spuds = dish("Spuds", [stage({ min: 50, uses: "oven", temp: 200, space: 1, maxWait: 5 })]);
  const p = plan(meal([joint, spuds]));
  assert.equal(p.items[spuds.stages[0].id].e, T);
  assert.deepEqual(p.issues, []);
});

test("a second oven is used when it helps", () => {
  const m = meal([dish("A", [stage({ uses: "oven", temp: 220 })]), dish("B", [stage({ uses: "oven", temp: 150 })])]);
  m.resources.top = { id: "top", name: "Top oven", kind: "oven", capacity: 1, order: 9 };
  const p = plan(m);
  check(m, p);
  assert.deepEqual(Object.values(p.items).map((i) => i.e), [T, T]);
  assert.equal(new Set(Object.values(p.items).map((i) => i.res)).size, 2);
});

test("prep jobs get breathing space, but not at the cost of being late", () => {
  const list = [1, 2, 3].map((k) => dish("Prep " + k, [stage({ min: 10, hands: true, maxWait: 240 })]));
  const ends = (p) => list.map((d) => T - p.items[d.stages[0].id].e).sort((a, b) => a - b);
  assert.deepEqual(ends(plan(meal(list))), [5, 20, 35]);
  assert.deepEqual(ends(plan(meal(list, { breather: 0 }))), [0, 10, 20]);
  assert.equal(plan(meal(list), { from: T - 30 }).serve, T);
});

test("one cook can't do two things at once, two can", () => {
  const list = [dish("A", [stage({ hands: true })]), dish("B", [stage({ hands: true })])];
  const one = plan(meal(list));
  check(meal(list), one);
  assert.equal(one.issues.length, 1);
  assert.deepEqual(plan(meal(list, { cooks: 2 })).issues, []);
});

test("gravy waits for the turkey to come out", () => {
  const m = christmas();
  check(m, plan(m));
});

test("dependencies that go in a circle are ignored rather than hanging", () => {
  const a = dish("A", [stage()]); const b = dish("B", [stage()]);
  a.stages[0].after = b.stages[0].id; b.stages[0].after = a.stages[0].id;
  assert.equal(Object.keys(plan(meal([a, b])).items).length, 2);
});

test("a full Christmas dinner: valid, tight, and quick to work out", () => {
  const m = christmas();
  const t0 = performance.now();
  const p = plan(m);
  const ms = performance.now() - t0;
  check(m, p);
  assert.equal(p.serve, T);
  assert.ok(ms < 3000, `took ${ms} ms`);
  assert.ok(p.issues.length <= 2, JSON.stringify(p.issues, null, 1));
  assert.deepEqual(plan(m), p, "the same meal always gives the same plan");
});

test("random meals never break a rule", () => {
  let seed = 42;
  const rand = (k) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % k; };
  for (let k = 0; k < 40; k++) {
    const list = Array.from({ length: 2 + rand(8) }, () => dish("R", Array.from({ length: 1 + rand(4) }, () => {
      const uses = ["", "oven", "hob", "microwave"][rand(4)];
      return stage({ min: 1 + rand(90), uses, hands: rand(3) === 0, space: 1, temp: uses === "oven" ? 140 + 10 * rand(9) : 0, maxWait: rand(60),
        who: ["", "", "1", "-1", "2", "3"][rand(6)], ahead: ["", "", "", "", "eve", "morning", "at"][rand(7)], aheadAt: "09:30", aheadDays: rand(2) });
    }), { readyBefore: [0, 0, 0, 30, -40][rand(5)] }));
    for (const d of list) {
      if (!d.readyBefore && rand(5) === 0) d.serveLast = true;
      for (const st of d.stages) if (st.uses && rand(3) === 0) st.alt = { uses: ["hob", "microwave", "oven"][rand(3)], min: 1 + rand(60), temp: 0, space: 1 };
      for (const st of d.stages) if (st.alt?.uses === "oven") st.alt.temp = 180;
    }
    const m = meal(list, { cooks: 1 + rand(3), dishUp: [0, 10, 15][rand(3)], notBefore: ["", "07:30"][rand(2)],
      busy: rand(2) ? { w: { id: "w", name: "church", from: "10:00", to: "11:30", who: ["", "1"][rand(2)] } } : {} });
    check(m, plan(m, { rounds: 60 }));
    const floor = T - rand(200);
    check(m, plan(m, { from: floor, rounds: 30 }), { floor });
  }
});

test("missing equipment and oversize dishes are reported, not fatal", () => {
  const m = meal([dish("A", [stage({ uses: "bbq" })]), dish("B", [stage({ uses: "oven", temp: 180, space: 5 })])]);
  const p = plan(m);
  assert.equal(p.issues.length, 2);
  assert.equal(Object.keys(p.items).length, 2);
});

test("starting too late moves the meal by just enough", () => {
  const m = meal([dish("Pie", [stage({ min: 60, uses: "oven", temp: 180 })])]);
  assert.equal(plan(m, { from: T - 45 }).serve, T + 30);     // 15 of it is the oven heating up
  assert.equal(plan(m, { from: T - 75 }).serve, T);
});

test("a cold oven's heat-up time is allowed for, and a hot one's isn't", () => {
  const bake = dish("Rolls", [stage({ min: 30, uses: "oven", temp: 180, maxWait: 5 })]);
  const id = bake.stages[0].id;
  const m = meal([bake]);
  const now = T - 10;
  const steps = (p, dials = {}) => ovenSteps(m, p.items, { now, dials });
  let p = plan(m, { from: now });
  check(m, p, { floor: now });
  assert.equal(p.serve, T + 35);
  assert.ok(ovenSteps(m, p.items)[0].t >= now);

  m.schedule = plan(m);
  m.live = { startedAt: now, stages: {}, dials: {} };
  p = plan(m, { now });
  check(m, p, { floor: now });
  assert.deepEqual([p.items[id].s, steps(p)[0].t], [now + 15, now]);
  m.live.dials.oven = { t: 180 };                             // the cook says it's on
  assert.equal(plan(m, { now }).items[id].s, now);
  m.live.dials.oven = { t: 230 };                             // on, but no use for this
  p = plan(m, { now });
  check(m, p, { floor: now });
  assert.ok(steps(p, m.live.dials).every((o) => o.t >= now));

  // something's roasting in it at a temperature the rolls can share, so it must be hot
  const joint = dish("Joint", [stage({ min: 60, uses: "oven", temp: 170 })]);
  m.dishes[joint.id] = joint;
  m.live = { startedAt: now, stages: { [joint.stages[0].id]: { s: now - 20 } }, dials: {} };
  m.schedule = plan({ ...m, live: null });
  assert.equal(plan(m, { now }).items[id].e, plan(m, { now }).serve);
  m.live.stages[joint.stages[0].id] = { s: now - 55 };
  assert.equal(plan(m, { now }).items[id].s, now);
});

test("dishing up: food for the table is ready first, and puddings work round it", () => {
  const list = [dish("Sprouts", [stage({ min: 8, hands: true, maxWait: 15 })]), dish("Carrots", [stage({ min: 12, uses: "hob", maxWait: 5 })]),
    dish("Starter", [stage({ min: 5, hands: true })], { readyBefore: 40 }), dish("Pudding", [stage({ min: 30, hands: true, maxWait: 60 })], { readyBefore: -20 })];
  const m = meal(list, { dishUp: 10 });
  const p = plan(m);
  check(m, p);
  const end = (d) => p.items[d.stages[0].id].e;
  assert.deepEqual([end(list[0]), end(list[1]), end(list[2])], [T - 10, T - 10, T - 40]);
  assert.ok(end(list[3]) <= T - 18, "the pudding needs the cook before the sprouts do");
  // the minutes spent dishing up aren't a wait anybody can do anything about
  assert.deepEqual(p.issues.filter((i) => i.dish === list[1].id), []);
  assert.ok(runSheet(m, p).some((r) => r.type === "dishup" && r.t === T - 10));
  // 0 is a plan without any of this
  const none = plan({ ...m, dishUp: 0 });
  assert.equal(none.items[list[1].stages[0].id].e, T);
  assert.equal(plan({ ...m, dishUp: undefined }).dishUp, 10);
  // being a little late costs a little, not a whole dishing-up block
  const one = meal([dish("Carve", [stage({ min: 20, hands: true })])], { dishUp: 10 });
  assert.equal(plan(one, { from: T - 28 }).serve, T + 2);
});

test("make-ahead: a job goes in the window asked for, and nothing after it moves", () => {
  const pigs = dish("Pigs", [stage({ name: "Wrap", min: 15, hands: true, maxWait: 1440 }), stage({ name: "Cook", min: 35, uses: "oven", temp: 180, maxWait: 30 })]);
  const cabbage = dish("Cabbage", [stage({ name: "Shred", min: 15, hands: true, maxWait: 720 }), stage({ name: "Simmer", min: 90, uses: "hob", maxWait: 2880 }), stage({ name: "Reheat", min: 10, uses: "hob", maxWait: 20 })]);
  const m = meal([pigs, cabbage]);
  const before = plan(m);
  pigs.stages[0].ahead = "eve";
  cabbage.stages[1].ahead = "eve";
  const p = plan(m);
  check(m, p);
  assert.deepEqual(p.issues, []);
  const eve = toMin("2026-12-24T21:30");
  assert.ok(p.items[pigs.stages[0].id].e <= eve && p.items[cabbage.stages[1].id].e <= eve);
  assert.ok(p.items[cabbage.stages[0].id].e <= p.items[cabbage.stages[1].id].s, "what comes first moves with it");
  for (const st of [pigs.stages[1], cabbage.stages[2]]) assert.deepEqual(p.items[st.id], before.items[st.id]);

  pigs.stages[0].ahead = "at"; pigs.stages[0].aheadAt = "09:15";
  assert.equal(plan(m).items[pigs.stages[0].id].s, toMin("2026-12-25T09:15"));
  pigs.stages[0].aheadDays = 1;
  assert.equal(plan(m).items[pigs.stages[0].id].s, toMin("2026-12-24T09:15"));
  pigs.stages[0].aheadDays = 0;
  // longer than it keeps: done as asked, and reported
  pigs.stages[0].maxWait = 60;
  const q = plan(m);
  check(m, q);
  assert.deepEqual(q.issues.map((i) => [i.kind, i.stage]), [["wait", pigs.stages[0].id]]);
  // once the evening has gone, it's planned like anything else and dinner doesn't move
  pigs.stages[0].ahead = "eve";
  const late = plan(m, { from: T - 240 });
  assert.equal(late.serve, T);
  assert.ok(late.items[pigs.stages[0].id].s >= T - 240);
});

test("what could be done the day before is what keeps for a day", () => {
  const m = christmas();
  const names = couldGoAhead(m).map((x) => `${x.d.name}: ${x.st.name}`);
  assert.ok(["Pigs in blankets: Wrap", "Braised red cabbage: Simmer gently", "Cranberry sauce: Simmer"].every((x) => names.includes(x)), names.join());
  assert.ok(!names.some((x) => /turkey|parboil/i.test(x)));
  for (const { st } of couldGoAhead(m)) st.ahead = "eve";
  const p = plan(m);
  check(m, p);
  assert.ok(!p.issues.some((i) => i.kind === "pin"));
  assert.equal(couldGoAhead(m).length, 0);
});

test("busy times: hands-on jobs go round them, cooking carries on, and the impossible is reported", () => {
  const church = { w: { id: "w", name: "church", from: "10:00", to: "11:30", who: "" } };
  const joint = dish("Joint", [stage({ name: "Season", min: 10, hands: true, maxWait: 60 }), stage({ name: "Roast", min: 260, uses: "oven", temp: 160, every: 60, everyText: "baste", maxWait: 5 })]);
  const veg = dish("Veg", [stage({ name: "Peel", min: 30, hands: true, maxWait: 300 }), stage({ name: "Boil", min: 150, uses: "hob" })]);
  const m = meal([joint, veg], { busy: church, notBefore: "07:30" });
  const p = plan(m);
  check(m, p);
  assert.ok(p.items[veg.stages[0].id].e <= toMin("2026-12-25T10:00"));
  assert.ok(p.items[joint.stages[1].id].s < toMin("2026-12-25T11:30"), "the roast doesn't need anybody");
  assert.deepEqual(p.issues.map((i) => i.kind), ["busy"]);
  assert.match(p.issues[0].text, /needs someone to baste at .*during church/);

  // nobody's there to put a shorter roast in at 10:40, so it goes in before they leave
  joint.stages[1].min = 200;
  const early = plan(m);
  check(m, early);
  assert.equal(early.items[joint.stages[1].id].s, toMin("2026-12-25T10:00"));
  assert.ok(early.issues.some((i) => i.kind === "wait" && i.stage === joint.stages[1].id));

  // a cook who isn't at church can carry on
  assert.ok(plan({ ...m, cooks: 2, busy: { w: { ...church.w, who: "1" } } }).items[veg.stages[0].id].e > toMin("2026-12-25T10:00"));

  // the bird has to go in before anyone's allowed up: dinner stays, and it says so
  joint.stages[1].min = 420;
  const q = plan(m);
  check(m, q);
  assert.equal(q.serve, T);
  assert.ok(q.issues.some((i) => i.kind === "busy" && i.stage === joint.stages[0].id && /before 07:30/.test(i.text)));
});

test("a hands-on job in the oven is planned round busy times and dishing up too", () => {
  const church = { w: { id: "w", name: "church", from: "10:00", to: "11:00", who: "" } };
  const at = (temp) => dish("Pancakes", [stage({ name: "Turn them", min: 20, uses: "oven", temp, hands: true })]);
  for (const busy of [undefined, church]) for (const dishUp of [0, 10]) for (const readyBefore of [0, 40, -45]) {
    const m = meal([{ ...at(180), readyBefore }, at(220)], { busy, dishUp });
    check(m, plan(m));
  }
});

test("no jobs before: one that can't fit after it is done earlier and reported, with or without a busy time", () => {
  for (const busy of [undefined, { b: { id: "b", name: "Walk", from: "12:00", to: "12:10", who: "" } }]) for (const notBefore of ["08:00", "09:30", "11:00", "13:00"]) {
    const m = { ...christmas(), dishUp: 10, notBefore, busy };
    const p = plan(m);
    for (const it of Object.values(p.items)) assert.ok(Number.isFinite(it.s) && it.s > T - 1440, `a job has no real time with nothing before ${notBefore}`);
    check(m, p);
  }
});

test("named cooks: every job has one person, chosen or kept off", () => {
  const list = [1, 2, 3, 4].map((k) => dish("Job " + k, [stage({ min: 20, hands: true, maxWait: 60 })]));
  const m = meal(list, { cooks: 2, names: { 1: "Sam", 2: "Alex" } });
  check(m, plan(m));
  const cooks = (p) => list.map((d) => p.items[d.stages[0].id].cook);
  assert.deepEqual(new Set(cooks(plan(m))), new Set([1, 2]));
  list.forEach((d) => { d.stages[0].who = "2"; });
  assert.deepEqual(cooks(plan(m)), [2, 2, 2, 2]);
  list.forEach((d) => { d.stages[0].who = "-2"; });
  check(m, plan(m));
  assert.deepEqual(cooks(plan(m)), [1, 1, 1, 1]);
  assert.deepEqual(cooks(plan({ ...m, cooks: 1 })), [1, 1, 1, 1], "someone who's gone home can't be kept to");
  m.live = { stages: {}, dials: {} };
  m.schedule = plan(m, { now: T - 200 });
  assert.match(alerts(m, T - 200).find((a) => a.id === `${list[0].stages[0].id}-start`).title, /^Sam: Job 1/);
});

test("the stamp changes with anything that moves a plan, and not with names", () => {
  const m = christmas();
  const p = plan(m);
  assert.equal(p.of, stampOf(m));
  const same = structuredClone(m);
  const d = Object.values(same.dishes)[0];
  Object.assign(d, { name: "Bird" });
  Object.assign(d.stages[0], { note: "x", how: ["y"] });
  Object.assign(same, { name: "New name", guests: 3, names: { 1: "Sam" } });
  same.resources.oven.name = "Top";
  same.dishes = Object.fromEntries(Object.entries(same.dishes).reverse());
  assert.equal(stampOf(same), p.of);
  for (const change of [(x) => { Object.values(x.dishes)[1].stages[0].min++; }, (x) => { x.resources.oven.capacity = 2; }, (x) => { x.cooks = 2; },
    (x) => { x.breather = 0; }, (x) => { x.dishUp = 5; }, (x) => { x.serveAt = "2026-12-25T15:00"; }, (x) => { x.notBefore = "08:00"; }, (x) => { delete x.dishes[Object.keys(x.dishes)[0]]; }]) {
    const other = structuredClone(m);
    change(other);
    assert.notEqual(stampOf(other), p.of, String(change));
  }
});

test("a late starter slips on its own; a late pudding doesn't move the meal", () => {
  const starter = dish("Starter", [stage({ min: 30 })], { readyBefore: 40 });
  const pud = dish("Pudding", [stage({ min: 100 })], { readyBefore: -45 });
  const p = plan(meal([starter, pud]), { from: T - 50 });
  assert.equal(p.serve, T);
  assert.deepEqual(p.late, { [starter.id]: 20, [pud.id]: 5 });
});

test("a pudding isn't called late once the whole meal has moved to make room for it", () => {
  const joint = dish("Joint", [stage({ min: 240 })]);
  const pud = dish("Pudding", [stage({ min: 120 })], { readyBefore: -45 });
  const p = plan(meal([joint, pud]), { from: T - 30 });
  assert.equal(p.serve, T + 210);
  assert.deepEqual(p.late, {});
});

/* ---------- cooking ---------- */

function liveMeal() {
  const turkey = dish("Turkey", [
    stage({ name: "Roast", min: 180, uses: "oven", temp: 160, space: 2, every: 60, everyText: "baste" }),
    stage({ name: "Rest", min: 45, maxWait: 45 }), stage({ name: "Carve", min: 15, hands: true, maxWait: 10 })]);
  const spuds = dish("Spuds", [stage({ name: "Roast", min: 50, uses: "oven", temp: 200, maxWait: 10 })]);
  const m = meal([turkey, spuds]);
  m.schedule = plan(m);
  m.live = { startedAt: T - 400, stages: {}, dials: {} };
  return { m, turkey, spuds, roast: turkey.stages[0].id, rest: turkey.stages[1].id, carve: turkey.stages[2].id, chips: spuds.stages[0].id };
}

test("resting starts and ends by itself", () => {
  const { m, roast, rest } = liveMeal();
  m.live.stages[roast] = { s: T - 250, e: T - 70 };
  assert.deepEqual(liveStages(m, T - 60)[rest], { state: "running", s: T - 70, e: T - 25, auto: true });
  assert.equal(liveStages(m, T - 20)[rest].state, "done");
});

test("an overrunning roast pushes what follows, and only as far as needed", () => {
  const { m, roast, carve } = liveMeal();
  m.live.stages[roast] = { s: m.schedule.items[roast].s, ext: 60 };
  const now = m.schedule.items[roast].s + 100;
  const p = plan(m, { now });
  check(m, p, { floor: now });
  const end = m.live.stages[roast].s + 240;
  assert.ok(p.items[carve].s >= end + 45);
  // the turkey alone needs: roast end + rest + carve. The potatoes need the oven after it.
  assert.equal(p.serve, Math.max(T, end + 60, end + CHANGEOVER + 50));
});

test("on time means no drift; a late start is noticed after the grace period", () => {
  const { m, roast } = liveMeal();
  const s = m.schedule.items[roast].s;
  assert.equal(drift(m, s), null);
  assert.equal(drift(m, s + 3), null);
  assert.equal(drift(m, s + 10).by, 10);
  m.live.stages[roast] = { s: s + 1 };
  assert.equal(drift(m, s + 20), null);
});

test("the last thing in a dish running late is noticed, and moves what it's wanted for", () => {
  const late = (o = {}, extra = {}) => {
    const d = dish("Spuds", [stage({ min: 55, uses: "oven", temp: 200 })], o);
    const m = meal([d], { dishUp: 10, ...extra });
    m.schedule = plan(m);
    const id = d.stages[0].id;
    m.live = { startedAt: T - 200, stages: {}, dials: { oven: { t: 200 } }, timers: {} };
    return { m, d, id, start: (by) => { m.live.stages[id] = { s: m.schedule.items[id].s + by }; return m.schedule.items[id].s + by + 1; } };
  };
  let { m, d, id, start } = late();
  assert.equal(drift(m, start(3)), null, "a few minutes is what dishing up has room for");
  assert.equal(plan(m, { now: start(3) }).serve, T);
  let now = start(30);
  assert.deepEqual([drift(m, now).by, drift(m, now).stage.id], [30, id]);
  m.schedule = plan(m, { now });
  assert.deepEqual([m.schedule.serve, m.schedule.items[id].e], [T + 30, T + 20]);
  assert.equal(drift(m, now + 1), null, "once it's been accepted there's nothing more to say");
  assert.equal(plan(m, { now: now + 1 }).serve, T + 30);
  m.live.stages[id].ext = 15;
  assert.equal(drift(m, now + 1).by, 15);
  m.live.served = now;
  assert.deepEqual([drift(m, now + 1), plan(m, { now: now + 1 }).serve], [null, T]);

  ({ m, d, id, start } = late({ readyBefore: 40 }));           // a starter slips on its own as far as the meal, then moves it
  now = start(20);
  assert.deepEqual([plan(m, { now }).serve, plan(m, { now }).late], [T, { [d.id]: 20 }]);
  now = start(50);
  assert.deepEqual([plan(m, { now }).serve, plan(m, { now }).late], [T + 10, { [d.id]: 40 }]);
  ({ m, d, start } = late({ readyBefore: -45 }));              // a pudding doesn't move it at all
  now = start(50);
  assert.deepEqual([plan(m, { now }).serve, plan(m, { now }).late], [T, { [d.id]: 50 }]);
});

test("something started before what it should wait for doesn't move dinner", () => {
  const joint = dish("Joint", [stage({ min: 60, uses: "oven", temp: 160 }), stage({ name: "Carve", min: 10, hands: true })]);
  const gravy = dish("Gravy", [stage({ min: 15, uses: "hob", hands: true, maxWait: 30, after: joint.stages[1].id })]);
  const m = meal([joint, gravy], { cooks: 2 });
  m.schedule = plan(m);
  const now = T - 40;
  m.live = { startedAt: T - 100, stages: { [joint.stages[0].id]: { s: T - 95 }, [gravy.stages[0].id]: { s: now - 1, cook: 1 } }, dials: {}, timers: {} };
  assert.equal(plan(m, { now }).serve, T);
  // and the same for an earlier stage that's been undone
  const spuds = dish("Spuds", [stage({ name: "Peel", min: 20, hands: true, maxWait: 300 }), stage({ min: 60, uses: "oven", temp: 200 })]);
  const u = meal([spuds]);
  u.schedule = plan(u);
  u.live = { startedAt: T - 100, stages: { [spuds.stages[1].id]: { s: T - 60 } }, dials: {}, timers: {} };
  const p = plan(u, { now: T - 50 });
  assert.equal(p.serve, T);
  assert.ok(p.items[spuds.stages[0].id].s >= T - 50 && p.items[spuds.stages[0].id].e <= T);
});

test("a re-plan with nothing changed keeps the plan", () => {
  const { m, roast } = liveMeal();
  const s = m.schedule.items[roast].s;
  m.live.stages[roast] = { s };
  const p = plan(m, { now: s + 30 });
  assert.equal(p.serve, T);
  for (const [id, it] of Object.entries(m.schedule.items)) assert.ok(Math.abs(p.items[id].s - it.s) <= 1, id);
});

test("fractional tap times are handled", () => {
  const { m, roast, rest } = liveMeal();
  m.live.stages[roast] = { s: T - 250.4, e: T - 70.6 };
  const p = plan(m, { now: T - 66.3 });
  assert.ok(p.items[rest].s <= T - 70 && Number.isInteger(p.items[rest].e));
});

test("oven steps: preheat, change, off, and the dial for a conventional oven", () => {
  const { m, roast, chips } = liveMeal();
  const steps = ovenSteps(m, m.schedule.items);
  assert.deepEqual(steps.map((o) => [o.kind, o.temp]), [["preheat", 160], ["set", 200], ["off", 0]]);
  assert.equal(steps[0].t, m.schedule.items[roast].s - 15);
  assert.equal(steps[1].t, m.schedule.items[roast].e);
  assert.equal(steps[2].t, m.schedule.items[chips].e);
  assert.equal(dial({ kind: "oven", fan: false }, 160), 180);
  assert.equal(dial({ kind: "oven", fan: true }, 160), 160);
});

test("oven steps disappear as they're confirmed, and off stays until it is", () => {
  const { m, roast, chips } = liveMeal();
  const it = m.schedule.items;
  const steps = (now) => ovenSteps(m, liveItems(m, now), { now, dials: m.live.dials }).map((o) => o.kind + o.temp);
  assert.deepEqual(steps(it[roast].s - 20), ["preheat160", "set200", "off0"]);
  m.live.dials.oven = { t: 160 };
  assert.deepEqual(steps(it[roast].s - 5), ["set200", "off0"]);
  m.live.stages[roast] = { s: it[roast].s, e: it[roast].e };
  m.live.dials.oven = { t: 200 };
  assert.deepEqual(steps(it[roast].e + 5), ["off0"]);
  m.live.stages[chips] = { s: it[chips].s, e: it[chips].e };
  assert.deepEqual(steps(it[chips].e + 5), ["off0"]);
  m.live.dials.oven = { t: null };
  assert.deepEqual(steps(it[chips].e + 5), []);
  // confirmed off in the same minute the last dish came out: "turn on" must not come back
  assert.deepEqual(steps(it[chips].e - 1), []);
});

test("alerts cover starts, reminders, ends and the oven, and drop what's done", () => {
  const { m, roast, rest } = liveMeal();
  const s = m.schedule.items[roast].s;
  let ids = alerts(m, s - 60).map((a) => a.id);
  assert.ok(ids.includes(`${roast}-start`) && ids.includes("oven-oven-preheat-160") && !ids.includes(`${rest}-start`));
  m.live.stages[roast] = { s };
  ids = alerts(m, s + 1).map((a) => a.id);
  assert.ok(!ids.some((x) => x.startsWith(`${roast}-start`)) && ids.includes(`${roast}-end`));
  assert.equal(ids.filter((x) => x.startsWith(`${roast}-r`)).length, reminders({ every: 60 }, { s, e: s + 180 }).length);
});

test("the oven isn't to be turned off or changed with something still in it", () => {
  const { m, roast, chips } = liveMeal();
  const it = m.schedule.items;
  const oven = (now) => alerts(m, now).filter((a) => a.id.startsWith("oven")).map((a) => a.title);
  m.live.dials.oven = { t: 160 };
  m.live.stages[roast] = { s: it[roast].s };
  assert.ok(oven(it[roast].s + 5).some((t) => t.startsWith("Change")), "the change is announced for when it should come out");
  assert.ok(!oven(it[roast].e + 5).some((t) => t.startsWith("Change")), "but it has run over, so not yet");
  m.live.stages[roast].e = it[roast].e + 6;
  assert.ok(oven(it[roast].e + 7).some((t) => t.startsWith("Change")));
  m.live.dials.oven = { t: 200 };
  m.live.stages[chips] = { s: it[chips].s };
  for (const by of [-20, 0, 3, 9]) assert.deepEqual(oven(it[chips].e + by), []);
  m.live.stages[chips].e = it[chips].e + 10;
  assert.deepEqual([0, 5].map((k) => alerts(m, it[chips].e + 11 + k).filter((a) => a.id.startsWith("oven")).map((a) => a.at / 60000 - it[chips].e)), [[10], [10]], "once, when it came out");
});

test("an oven used again after a long gap isn't to be turned off once it's back on", () => {
  const pies = dish("Pies", [stage({ uses: "oven", temp: 180, maxWait: 600 })], { readyBefore: 240 });
  const spuds = dish("Spuds", [stage({ min: 55, uses: "oven", temp: 180 })]);
  const m = meal([pies, spuds]);
  m.schedule = plan(m);
  const [a, b] = [pies, spuds].map((d) => m.schedule.items[d.stages[0].id]);
  m.live = { startedAt: a.s - 20, stages: { [pies.stages[0].id]: { s: a.s, e: a.e } }, dials: { oven: { t: 180, at: a.s - 15 } } };
  const steps = (now) => ovenSteps(m, liveItems(m, now), { now, dials: m.live.dials }).map((o) => [o.kind, o.t]);
  assert.deepEqual(steps(a.e + 1), [["off", a.e], ["preheat", b.s - 15], ["off", b.e]]);
  m.live.dials.oven = { t: null, at: a.e + 2 };
  assert.deepEqual(steps(a.e + 3), [["preheat", b.s - 15], ["off", b.e]]);
  m.live.dials.oven = { t: 180, at: b.s - 14 };
  assert.deepEqual(steps(b.s - 13), [["off", b.e]]);
  m.live.stages[spuds.stages[0].id] = { s: b.s };
  assert.deepEqual(steps(b.s + 5), [["off", b.e]]);
});

test("a missed step is chased twice, louder the second time, until it's started", () => {
  const { m, roast, carve } = liveMeal();
  const s = m.schedule.items[roast].s;
  const mine = (id) => alerts(m, s - 60).filter((a) => a.id.startsWith(id));
  assert.deepEqual(mine(roast).map((a) => [a.at / 60000 - s, a.priority]), [[0, undefined], [5, undefined], [10, 5]]);
  assert.match(mine(roast)[1].title, /^Still waiting: Turkey: Roast, due \d\d:\d\d$/);
  assert.equal(mine(carve).length, 1, "it can't be started yet, so it isn't chased");
  m.live.stages[roast] = { s };
  assert.deepEqual(mine(roast).filter((a) => a.id.includes("-end")).map((a) => a.title),
    ["Turkey: Roast time is up", "Turkey: Roast time was up 5 min ago", "Turkey: Roast time was up 10 min ago"]);
  m.nag = 0;
  assert.equal(mine(roast).filter((a) => a.id.includes("-end")).length, 1);
});

test("quick timers ring but don't change the plan", () => {
  const { m, roast } = liveMeal();
  const s = m.schedule.items[roast].s;
  const before = [plan(m, { now: s - 60 }), stampOf(m), alertStamp(m)];
  m.live.timers = { t: { id: "t", name: "Plates", s, min: 10 } };
  assert.deepEqual([plan(m, { now: s - 60 }), stampOf(m)], before.slice(0, 2));
  assert.notEqual(alertStamp(m), before[2]);
  assert.equal(alerts(m, s).find((a) => a.id === "timer-t").at / 60000, s + 10);
});

test("dishing up and the leftovers are announced, from when dinner was really served", () => {
  const { m } = liveMeal();
  m.dishUp = 10;
  m.schedule = plan(m, { now: T - 400 });
  const at = (id) => { const a = alerts(m, T - 400).find((x) => x.id === id); return a && a.at / 60000 - m.schedule.serve; };
  assert.deepEqual([at("dish-up"), at("leftovers")], [-10, LEFTOVERS]);
  assert.ok(LEFTOVERS >= 60 && LEFTOVERS <= 120);              // Food Standards Agency: within one to two hours
  m.live.served = m.schedule.serve + 25;
  assert.deepEqual([at("dish-up"), at("leftovers")], [undefined, 25 + LEFTOVERS]);
});

test("the run sheet is in time order and ends with the last thing", () => {
  const m = christmas();
  const sheet = runSheet(m, plan(m));
  for (let k = 1; k < sheet.length; k++) assert.ok(sheet[k].t >= sheet[k - 1].t);
  assert.ok(sheet.some((x) => x.type === "serve"));
});

/* ---------- the dish library ---------- */

test("turkey times are the Food Standards Agency's", () => {
  assert.equal(turkeyMinutes(4), 200);
  assert.equal(turkeyMinutes(5), 200);
  assert.equal(turkeyMinutes(6.5), 260);
  assert.equal(turkeyMinutes(8), 280);
});

test("meat timings, temperatures and checks are the ones their sources give", () => {
  // name, kg, minutes in the oven or pan, fan C, core C. The sources are at the top of library.js: change them together.
  const roast = (key, kg, o = {}) => {
    const list = LIBRARY.find((e) => e.key === key).stages({ n: 6, kg, ...o });
    const st = list.find((s) => s.check);
    return [st.min, st.temp, st.check.temp, list.find((s) => /^Rest/.test(s.name)).min];
  };
  assert.deepEqual(roast("chicken", 2), [110, 160, 75, 20]);          // FSA 45/kg + 20
  assert.deepEqual(roast("goose", 4), [140, 180, 75, 30]);            // FSA 35/kg
  assert.deepEqual(roast("duck", 2), [90, 180, 75, 20]);              // FSA 45/kg
  assert.deepEqual(roast("turkey", 5), [200, 160, 75, 45]);
  assert.deepEqual(roast("crown", 2), [110, 160, 75, 30]);
  assert.deepEqual(roast("beef", 2), [135, 160, 70, 30]);             // AHDB 25 per 450 g + 25
  assert.deepEqual(roast("beef", 2, { done: "rare" }), [110, 160, 60, 30]);     // AHDB 20 per 450 g + 20
  assert.deepEqual(roast("beef", 2, { done: "medium" }), [135, 160, 70, 30]);
  assert.deepEqual(roast("beef", 2, { done: "well" }), [165, 160, 80, 30]);     // AHDB 30 per 450 g + 30
  assert.deepEqual(roast("lamb", 2), [135, 160, 70, 20]);             // AHDB 25 per 450 g + 25
  assert.deepEqual(roast("lamb", 2, { done: "well" }), [165, 160, 75, 20]);     // AHDB 30 per 450 g + 30
  assert.deepEqual(roast("pork", 2), [140, 160, 75, 20]);             // Love Pork 30 per 450 g + 30, less the 25 min blast
  assert.deepEqual(roast("gammon", 2), [110, 0, 75, 15]);             // Love Pork 20 per 450 g + 20
});

test("every roast has a check on its core temperature", () => {
  const meat = LIBRARY.filter((e) => e.main && e.kg);
  assert.ok(meat.length >= 9);
  assert.deepEqual(LIBRARY.filter((e) => e.done).map((e) => [e.key, doneChoices(e).map(([k]) => k), doneChoices(e, true).map(([k]) => k)]),
    [["beef", ["rare", "medium", "well"], ["medium", "well"]], ["lamb", ["medium", "well"], ["medium", "well"]]], "only where there's a source, and never rare for a rolled joint");
  for (const e of meat) {
    const checks = e.stages({ n: 6, kg: e.kg }).filter((s) => s.check);
    assert.equal(checks.length, 1, e.key);
    assert.ok(checks[0].check.temp >= 70 && checks[0].uses, e.key);
  }
  // a new dish with meat in it has to be one of these, which have a source, or not cook the meat here
  const known = [...meat.map((e) => e.key), "pigs", "stuffing", "sprouts", "gravy", "pate"];
  assert.deepEqual(LIBRARY.filter((e) => e.contains.includes("meat") && !known.includes(e.key)).map((e) => e.key), []);
});

test("defrosting follows the government's guidance, and needs somebody awake", () => {
  const list = (kg) => LIBRARY.find((e) => e.key === "turkey").stages({ n: 6, kg, frozen: true });
  assert.deepEqual([5, 6.5, 3].map((kg) => list(kg).find((s) => s.thaw).min / 60), [60, 78, 36]);     // FSA: 10-12 hours per kg
  assert.ok(list(5).find((s) => s.thaw).maxWait <= 1440);                                             // FSA-D: use within 24 hours
  assert.deepEqual(LIBRARY.filter((e) => e.freezes).map((e) => e.key), ["turkey", "crown"], "the source is about turkeys");
  for (const [kg, serve] of [[5, SERVE], [6.5, SERVE], [4, "2026-12-25T13:00"], [5.5, "2026-12-25T18:00"], [7, "2026-12-25T12:00"]]) {
    const d = dish("Turkey", list(kg).map((s) => stage(s)));
    const m = meal([d], { serveAt: serve, dishUp: 10 });
    const p = plan(m);
    check(m, p);
    const [move, ice, season] = d.stages.map((s) => p.items[s.id]);
    const h = new Date(move.s * 60000).getHours();
    assert.ok(h >= 7 && h < 22, `${kg} kg for ${serve}: moved at ${h}:00`);
    assert.equal(ice.s, move.e);
    assert.ok(season.s - ice.e <= 1440 && season.s - ice.s >= kg * 720, "defrosted all through, and used within a day");
    assert.deepEqual(p.issues, []);
    m.schedule = p;
    assert.deepEqual(stillFrozen(m, move.s - 60), []);
    const [late] = stillFrozen(m, move.s + 120), [gone] = stillFrozen(m, season.s - kg * 600 + 1);
    assert.deepEqual([late.ready, late.soonest], [move.s + 120 + kg * 720, move.s + 120 + kg * 600]);       // FSA: 10 to 12 hours a kg
    assert.equal(late.tight, late.soonest <= season.s);
    assert.equal(gone.tight, false);
    // in the fridge, but hours late: it still says so, and the plan has it as a compromise
    const slow = { ...m, early: { [d.stages[0].id]: { s: season.s - kg * 600 + 60, e: season.s - kg * 600 + 65 } } };
    slow.schedule = plan(slow);
    assert.ok(slow.schedule.issues.some((i) => i.kind === "late" && /won't be finished until/.test(i.text)), JSON.stringify(slow.schedule.issues));
    assert.deepEqual(stillFrozen(slow, season.s - 600).map((x) => [x.tight, x.since]), [[false, season.s - kg * 600 + 65]]);
    m.early = { [d.stages[0].id]: { s: move.s, e: move.s + 5 } };
    m.schedule = plan(m);
    assert.deepEqual(stillFrozen(m, move.s + 120), [], "it's in the fridge");
    assert.equal(m.schedule.serve, toMin(serve));
  }
});

test("a joint's weight follows the number of people, where a source says how much", () => {
  const w = (key, n) => weightFor(LIBRARY.find((e) => e.key === key), n);
  assert.deepEqual([6, 8, 10, 14].map((n) => w("turkey", n)), [3, 4, 5, 6.5]);         // GG: 3-4.5 kg for 6-8, 4-6 for 8-10, 6-6.5 for 12-15
  assert.deepEqual([w("crown", 6), w("beef", 8), w("lamb", 6), w("goose", 4), w("goose", 12)], [2.5, 2, 2, 4.5, 4.5]);
});

test("every library dish is well formed", () => {
  assert.equal(new Set(LIBRARY.map((e) => e.key)).size, LIBRARY.length);
  for (const e of LIBRARY) {
    assert.ok(CATEGORIES.includes(e.cat), e.key);
    assert.ok(Array.isArray(e.contains) && e.contains.every((x) => CONTAINS.includes(x)), `${e.key} says what's in it`);
    for (const [name, each, unit] of e.buy || []) assert.ok(typeof name === "string" && (each === undefined || each > 0) && (unit === undefined || ["g", "ml", ""].includes(unit)), e.key);
    for (const people of [2, 8, 20]) for (const s of e.stages({ n: people, kg: e.kg })) {
      assert.ok(s.min >= 1 && Number.isInteger(s.min), `${e.key}/${s.name}: ${s.min}`);
      assert.ok(!s.uses || KINDS[s.uses], e.key);
      assert.equal(s.temp > 0, s.uses === "oven", `${e.key}/${s.name}`);
      assert.ok(s.temp === 0 || (s.temp >= 100 && s.temp <= 230), e.key);
    }
  }
  for (const g of Object.values(GENERIC)) assert.ok(g().length);
});

test("what's boiled has time for the water to boil, and says when to put it in", () => {
  const of = (key, n = 6) => LIBRARY.find((e) => e.key === key).stages({ n }).find((s) => s.uses === "hob");
  for (const key of ["sprouts", "cauliflower", "beans", "broccoli", "cabbage", "peas"]) if (LIBRARY.some((e) => e.key === key)) {
    const s = of(key), [x] = s.once;
    assert.ok(s.min >= 12 && x.at >= 7 && x.at < s.min - 2, `${key}: ${s.min}, in at ${x.at}`);
    assert.ok(of(key, 12).min > s.min, key);
  }
  assert.equal(of("sprouts").min, 14);
});

test("search", () => {
  assert.equal(find("roast potato")[0].key, "roasties");
  assert.equal(find("sprout")[0].key, "sprouts");
  assert.equal(find("turk")[0].cat, "Mains");
  assert.equal(find("tiramisu").length, 0);
  assert.equal(find("").length, LIBRARY.length);
});

/* ---------- compromises that aren't ---------- */

const ROOMY = [{ id: "oven", name: "Oven", kind: "oven", capacity: 9, preheat: 15, order: 1 }, { id: "hob", name: "Hob", kind: "hob", capacity: 9, order: 2 }, { id: "mw", name: "Microwave", kind: "microwave", capacity: 3, order: 3 }];
test("no built-in dish has a compromise of its own", () => {
  for (const e of LIBRARY) {
    const m = meal([fromLibrary(e.key)], { dishUp: 10, cooks: 4, resources: byId(ROOMY) });
    const p = plan(m);
    check(m, p);
    assert.deepEqual(p.issues.map((i) => i.text), [], e.key);
  }
});

test("straight to the table: it finishes while everything else is dished up", () => {
  const m = meal([fromLibrary("yorkshires"), fromLibrary("carrots")], { dishUp: 10 });
  const p = plan(m);
  check(m, p);
  const [yorks, carrots] = Object.values(m.dishes).map((d) => p.items[d.stages.at(-1).id].e);
  assert.deepEqual([yorks, carrots], [T, T - 10]);
  assert.notEqual(stampOf(m), stampOf({ ...m, dishes: byId(Object.values(m.dishes).map((d) => ({ ...d, serveLast: false }))) }));
});

test("one joint turned down stays in the oven; anything else waits for it to change", () => {
  const pork = fromLibrary("pork");
  const m = meal([pork]);
  const p = plan(m);
  check(m, p);
  const [, blast, roast] = pork.stages.map((s) => p.items[s.id]);
  assert.deepEqual([roast.s - blast.e, p.issues], [0, []]);
  assert.deepEqual(ovenSteps(m, p.items).map((o) => [o.kind, o.temp, o.t]), [["preheat", 220, blast.s - 15], ["set", 160, blast.e], ["off", 0, roast.e]]);
  // something else at 220 can share the blast, or wait for the oven to change
  const other = dish("Other", [stage({ uses: "oven", temp: 220, min: 20, maxWait: 300 })]);
  const both = meal([pork, other]);
  check(both, plan(both));
  // two ovens: it isn't moved for nothing
  m.resources.top = { id: "top", name: "Top", kind: "oven", capacity: 1, preheat: 15, order: 9 };
  const q = plan(m);
  assert.equal(q.items[pork.stages[1].id].res, q.items[pork.stages[2].id].res);
  // and while cooking, turning it down doesn't wait for a heat-up
  m.schedule = plan(m);
  const now = m.schedule.items[pork.stages[1].id].s + 20;
  m.live = { startedAt: now - 60, stages: { [pork.stages[0].id]: { s: now - 50, e: now - 40 }, [pork.stages[1].id]: { s: now - 20, res: m.schedule.items[pork.stages[1].id].res } }, dials: {}, timers: {} };
  assert.equal(plan(m, { now }).items[pork.stages[2].id].s, now + 5);
});

/* ---------- either of two things ---------- */

test("a second choice of equipment is used when it helps, and only then", () => {
  const full = dish("Joint", [stage({ name: "Roast", min: 120, uses: "oven", temp: 160, space: 3 })]);
  const veg = () => dish("Parsnips", [stage({ name: "Roast", min: 40, uses: "oven", temp: 160, maxWait: 5, alt: { uses: "airfryer", min: 20, temp: 180, space: 1 } })]);
  const fryer = { id: "af", name: "Air fryer", kind: "airfryer", capacity: 1, preheat: 3, order: 4 };
  const [a, b] = [veg(), veg()];
  const m = meal([full, a]);
  assert.equal(plan(m).issues.length, 1, "no room, and nowhere else to go");
  m.resources.af = fryer;
  const p = plan(m);
  check(m, p);
  assert.deepEqual(p.issues, []);
  assert.deepEqual(p.items[a.stages[0].id], { s: T - 20, e: T, res: "af", alt: true });
  assert.ok(ovenSteps(m, p.items).some((o) => o.res === "af" && o.temp === 180));
  assert.deepEqual(plan(m), p);
  // with room in the oven, its first choice
  full.stages[0].space = 2;
  assert.equal(plan(m).items[a.stages[0].id].alt, undefined);
  // no oven at all: the only place it can go, and that isn't a compromise
  const none = meal([b], { resources: byId([fryer]) });
  assert.deepEqual([plan(none).items[b.stages[0].id].res, plan(none).issues], ["af", []]);
  // while cooking, what's in it stays in it, for as long as it takes there
  full.stages[0].space = 3;
  m.schedule = plan(m);
  m.live = { startedAt: T - 200, stages: { [a.stages[0].id]: { s: T - 20, res: "af", alt: true } }, dials: {}, timers: {} };
  assert.equal(liveStages(m, T - 10)[a.stages[0].id].e, T);
  assert.equal(plan(m, { now: T - 10 }).items[a.stages[0].id].alt, true);
  const other = structuredClone(m);
  Object.values(other.dishes)[1].stages[0].alt.min = 25;
  assert.notEqual(stampOf(m), stampOf(other));
});

/* ---------- before cooking starts ---------- */

function eveMeal() {
  const cabbage = dish("Cabbage", [stage({ name: "Shred", min: 15, hands: true, maxWait: 720, ahead: "eve" }), stage({ name: "Simmer", min: 90, uses: "hob", maxWait: 2880, ahead: "eve" }), stage({ name: "Reheat", min: 10, uses: "hob", maxWait: 20 })]);
  const pie = dish("Pie", [stage({ name: "Make", min: 20, hands: true, maxWait: 30 }), stage({ name: "Bake", min: 40, uses: "oven", temp: 180, maxWait: 10 })]);
  const m = meal([cabbage, pie], { name: "Dinner", dishUp: 10 });
  m.schedule = plan(m);
  return { m, cabbage, pie, shred: cabbage.stages[0].id, simmer: cabbage.stages[1].id };
}

test("jobs ticked off before cooking starts stay done, and the plan goes by them", () => {
  const { m, shred, simmer } = eveMeal();
  const now = m.schedule.items[shred].s + 20;
  assert.deepEqual(earlyJobs(m, now).map((x) => [x.st.name, x.state]), [["Shred", "waiting"], ["Simmer", "waiting"]]);
  assert.equal(nextJob(m, now).st.id, shred);
  const was = m.schedule.of;
  m.early = { [shred]: { s: now - 15, e: now } };
  assert.notEqual(stampOf(m), was);
  m.schedule = plan(m);
  check({ ...m, live: { stages: m.early } }, m.schedule);
  assert.equal(m.schedule.of, stampOf(m));
  assert.deepEqual(plan(m), m.schedule, "whatever the time is");
  assert.equal(m.schedule.serve, T);
  assert.equal(nextJob(m, now).st.id, simmer);
  assert.deepEqual(earlyJobs(m, now).map((x) => x.state), ["done", "waiting"]);
  // the same when a meal that was being cooked has been stopped for now
  const paused = { ...m, early: undefined, paused: { stages: m.early, dials: {}, timers: {} } };
  assert.equal(nextJob(paused, now).st.id, simmer);
});

test("reminders for a planned meal: the jobs before the day, then the first one of the day", () => {
  const { m, shred } = eveMeal();
  const now = T - 3 * 1440;
  const list = planAlerts(m, now);
  assert.ok(list.every((a) => a.plan && a.priority < 5));
  const at = (id) => list.find((a) => a.id === id)?.at / 60000;
  assert.equal(at(`${shred}-ahead`), m.schedule.items[shred].s);
  const first = Math.min(...Object.values(m.schedule.items).map((i) => i.s).filter((s) => s > T - 600));
  assert.deepEqual([at("first-soon"), at("first-late")], [first - 30, first + 10]);
  assert.match(list.find((a) => a.id === "first-soon").title, /^Dinner: first job at \d\d:\d\d$/);
  m.early = { [shred]: { s: now, e: now + 15 } };
  assert.ok(!planAlerts(m, now).some((a) => a.id.startsWith(shred)));
  // nobody's woken before they said
  assert.equal(planAlerts({ ...m, notBefore: "12:45" }, now).find((a) => a.id === "first-soon").at / 60000, Math.min(first, toMin("2026-12-25T12:45")));
  for (const o of [{ quiet: true }, { live: { stages: {} } }, { cooked: { stages: {} } }]) assert.deepEqual(planAlerts({ ...m, ...o }, now), []);
  assert.notEqual(alertStamp(m), alertStamp({ ...m, quiet: true }));
});

/* ---------- as soon as possible ---------- */

/** The meal as it's kept when it's to be as soon as possible from `now`, with its plan. */
const asap = (m, now) => {
  const x = { ...m, asap: now, serveAt: localInput(new Date(soonest(m, now) * 60000)) };
  return { ...x, schedule: plan(x) };
};

test("as soon as possible: everything is ready on time, nothing starts before now, and it's the same everywhere", () => {
  const now = toMin("2026-12-25T10:07");
  for (const m of [christmas(), { ...christmas(), dishUp: 10, cooks: 2 }, meal([fromLibrary("roasties")]), meal([fromLibrary("chicken"), fromLibrary("carrots"), fromLibrary("smokedsalmon"), fromLibrary("xmaspud")])]) {
    const x = asap(m, now), p = x.schedule;
    check(x, p, { floor: now });
    assert.equal(p.serve, toMin(x.serveAt));
    for (const d of Object.values(x.dishes)) if (d.readyBefore >= 0) assert.equal(p.late[d.id], undefined, `${d.name} is late`);
    assert.deepEqual(plan(structuredClone(x)), p);
  }
});

test("as soon as possible is as long as the longest dish when nothing's in the way, and dishing up is part of it", () => {
  const now = toMin("2026-12-25T18:00");
  const long = dish("Long", [stage({ min: 20, hands: true }), stage({ min: 60, uses: "hob" })]), short = dish("Short", [stage({ min: 30, uses: "hob" })]);
  assert.equal(soonest(meal([long, short]), now), now + 80);
  assert.equal(soonest(meal([long, short], { dishUp: 10 }), now), now + 90);
  assert.equal(soonest(meal([dish("Hot", [stage({ min: 40, uses: "oven", temp: 180 })])]), now), now + 55, "the oven has to heat up");
  // a starter keeps its place, and holds the meal up if it has to
  assert.equal(soonest(meal([dish("Soup", [stage({ min: 30, uses: "hob" })], { readyBefore: 20 })]), now), now + 50);
  // a pudding doesn't
  assert.equal(soonest(meal([short, dish("Pudding", [stage({ min: 180, uses: "hob" })], { readyBefore: -60 })]), now), now + 30);
});

test("as soon as possible can be after midnight, or days away", () => {
  const late = toMin("2026-12-25T23:30");
  const x = asap(meal([dish("Pie", [stage({ min: 90, uses: "hob" })])]), late);
  assert.equal(x.serveAt, "2026-12-26T01:00");
  assert.equal(x.schedule.serve, toMin(x.serveAt));
  const now = toMin("2026-12-20T18:00");
  const thaw = asap(meal([dish("Turkey", [stage({ min: 5, hands: true, awake: true }), stage({ min: 2880, thaw: true }), stage({ min: 60, uses: "oven", temp: 180 })])]), now);
  check(thaw, thaw.schedule, { floor: now });
  assert.ok(thaw.schedule.serve >= now + 2945 && thaw.schedule.serve < now + 2945 + 1440);
});

test("its times only hold for a few minutes, until something's been done", () => {
  const now = toMin("2026-12-25T18:00"), a = stage({ min: 10, hands: true }), x = asap(meal([dish("A", [a, stage({ min: 60, uses: "hob" })])]), now);
  assert.equal(overtaken(x, now + 5), false);
  assert.equal(overtaken(x, now + 7), true);
  assert.equal(overtaken({ ...x, asap: undefined }, now + 7), false);
  assert.equal(floating(x), true);
  assert.deepEqual(planAlerts(x, now, {}), [], "nobody's told to start something that can start any time");
  const begun = { ...x, early: { [a.id]: { s: now, e: now + 10 } } };
  assert.equal(floating(begun), false);
  assert.equal(overtaken({ ...x, live: { stages: {} } }, now + 60), false);
  assert.notEqual(stampOf(x), stampOf({ ...x, asap: now + 1 }));
  assert.equal(stampOf({ ...x, live: { stages: {} } }), stampOf({ ...x, asap: undefined, live: { stages: {} } }), "once it's being cooked it's a time like any other");
});
