/* What a dish is timed for, what to buy, who can't eat what, and recipes that are pasted in. */
import test from "node:test";
import assert from "node:assert/strict";
import { plan, toMin, stampOf } from "../site/planner.js";
import { LIBRARY, turkeyMinutes } from "../site/library.js";
import { dishFrom, dishFromRecipe, recipeFromText, retime, resize, savedFields, bundle, unbundle } from "../site/suggest.js";
import { scaleLine, servesFrom, recipeFor, shoppingList, shoppingText, nimblistItems } from "../site/shopping.js";
import { dietReport, dietLine, careWith, suggestContains } from "../site/diets.js";
import { icsFor } from "../site/calendar.js";
import { remedies, candidates } from "../site/remedies.js";
import { applyOps } from "../site/cooking.js";

const lib = (k) => LIBRARY.find((e) => e.key === k);
const KIT = { oven: { id: "oven", name: "Main oven", kind: "oven", capacity: 3, fan: true, preheat: 15, order: 1 }, hob: { id: "hob", name: "Hob", kind: "hob", capacity: 4, order: 2 } };
const meal = (keys, o = {}) => {
  const m = { kind: "meal", name: "Dinner", serveAt: "2026-12-25T14:00", guests: 6, cooks: 1, resources: KIT, dishes: {}, live: null, ...o };
  keys.forEach((k, i) => { const d = typeof k === "string" ? dishFrom(lib(k), m) : k; d.order = i; m.dishes[d.id] = d; });
  m.schedule = plan(m);
  return m;
};
const roastOf = (d) => d.stages.find((s) => s.name === "Roast");

test("another weight is another time, unless the cook set it", () => {
  const d = dishFrom(lib("turkey"), { guests: 10, dishes: {} });
  assert.deepEqual([d.kg, roastOf(d).min], [5, 200]);
  const a = retime(d, { kg: 8 });
  assert.deepEqual([a.dish.kg, roastOf(a.dish).min, a.changed, a.kept], [8, turkeyMinutes(8), ["roast 200 → 280 min"], []]);
  assert.deepEqual(a.dish.stages.map((s) => s.id), d.stages.map((s) => s.id));
  assert.equal(roastOf(d).min, 200, "the one it came from isn't touched");
  // typed a digit at a time, it ends in the same place
  assert.equal(roastOf(retime(retime(d, { kg: 1 }).dish, { kg: 12 }).dish).min, turkeyMinutes(12));
  roastOf(d).min = 230;
  d.stages[2].min = 60;
  const b = retime(d, { kg: 8 });
  assert.deepEqual([roastOf(b.dish).min, b.dish.stages[2].min, b.changed], [230, 60, []]);
  assert.deepEqual(b.kept.map((k) => [k.stage, k.mine, k.suggested]), [["Roast", 230, 280]]);
});

test("frozen, rare and rolled change what they should", () => {
  const t = dishFrom(lib("turkey"), { guests: 10, dishes: {} });
  const ice = retime(t, { frozen: true });
  assert.equal(ice.dish.stages.length, t.stages.length + 2);
  assert.equal(ice.dish.stages[1].min, 3600);
  assert.equal(retime(ice.dish, { kg: 6 }).dish.stages[1].min, 4320, "a bigger bird takes longer to defrost");
  assert.deepEqual(retime(ice.dish, { frozen: false }).dish.stages, t.stages);
  const b = dishFrom(lib("beef"), { guests: 8, dishes: {} });
  assert.deepEqual([b.done, b.kg, roastOf(b).min, roastOf(b).check.temp], ["medium", 2, 135, 70]);
  const rare = retime(b, { done: "rare" }).dish;
  assert.deepEqual([roastOf(rare).min, roastOf(rare).check.temp], [110, 60]);
  assert.equal(roastOf(retime(rare, { kg: 3 }).dish).min, 155, "it stays rare when it's weighed again");
  const rolled = retime(rare, { rolled: true }).dish;
  assert.deepEqual([rolled.done, roastOf(rolled).min, roastOf(rolled).check.temp], ["medium", 135, 70]);
});

test("a saved dish remembers what its timings were for", () => {
  const t = retime(dishFrom(lib("turkey"), { guests: 10, dishes: {} }), { kg: 5.2 }).dish;
  const saved = { id: "s", name: t.name, readyBefore: 0, stages: t.stages, main: true, mine: true, ...savedFields(t) };
  const again = dishFrom(saved, { guests: 4, dishes: {} });
  assert.deepEqual([again.kg, again.lib, again.forN, again.main], [5.2, "turkey", 10, true]);
  assert.equal(roastOf(retime(again, { kg: 7 }).dish).min, 245);
  // saved before weights were kept: its name says what it is, and nothing is assumed about the time
  const old = dishFrom({ ...saved, lib: undefined, kg: undefined, forN: undefined }, { guests: 4, dishes: {} });
  assert.deepEqual([old.lib, old.kg], ["turkey", undefined]);
  const weighed = retime(old, { kg: 7 });
  assert.deepEqual([roastOf(weighed.dish).min, weighed.kept.find((k) => k.stage === "Roast").suggested], [roastOf(old).min, 245]);
});

test("more people: a bigger joint is offered apart, with its time", () => {
  const m = meal(["turkey", "roasties", "goose"], { guests: 10 });
  const rows = resize(m, 14);
  const bird = rows.find((r) => r.joint);
  assert.equal(bird.text, "5 → 6.5 kg, roast 200 → 260 min");
  assert.equal(rows.filter((r) => r.joint).length, 1, "nothing says how much goose");
  assert.ok(rows.some((r) => r.d.lib === "roasties"));
});

test("an ingredient for more people, or fewer", () => {
  for (const [line, by, want] of [["400g potatoes", 2.5, "1 kg potatoes"], ["½ tsp salt", 2.5, "1¼ tsp salt"], ["2-3 garlic cloves", 2.5, "5-8 garlic cloves"], ["400g potatoes", 1.5, "600g potatoes"], ["1½ tbsp oil", 2, "3 tbsp oil"],
    ["1 1/2 tbsp oil", 2, "3 tbsp oil"], ["3 leeks", 2.5, "8 leeks"], ["1 onion", 0.5, "½ onion"], ["250 ml milk", 2, "500 ml milk"], ["1.5kg beef", 2, "3kg beef"], ["100g/4oz butter, melted", 2, "200g butter, melted"], ["500g (1lb) flour", 2, "1 kg flour"], ["750ml stock", 2, "1.5 l stock"], ["4 large eggs", 1.25, "5 large eggs"], ["100-150g cheese", 2, "200-300g cheese"]])
    assert.deepEqual(scaleLine(line, by), { text: want, scaled: true }, line);
  // no amount it can read: left alone, and marked
  for (const line of ["1 x 400g tin tomatoes", "400g tin chopped tomatoes", "2 x 400g tins beans", "20cm cake tin", "a pinch of salt", "salt and pepper", "180°C oven", "70% chocolate", ""]) assert.deepEqual(scaleLine(line, 3), { text: line, scaled: false }, line);
  assert.deepEqual(scaleLine("400g potatoes", 1), { text: "400g potatoes", scaled: true });
  for (const [y, n] of [["4 servings", 4], ["Serves 4-6", 4], ["serves: 8", 8], ["6 to 8 people", 6], ["4", 4], ["1 loaf", 0], ["", 0], ["Makes 12 muffins", 0]]) assert.equal(servesFrom(y), n, y);
  const d = { recipe: { yields: "1 loaf", ingredients: ["500g flour"] } };
  assert.deepEqual([recipeFor(d, 8).factor, recipeFor({ recipe: { ...d.recipe, feeds: 4 } }, 8).lines[0].text], [1, "1 kg flour"]);
});

test("one shopping list: like added to like, everything named, nothing guessed", () => {
  const pie = { id: "pie", name: "Leek pie", readyBefore: 0, stages: [{ id: "x", name: "Bake", min: 30, uses: "oven", space: 1, temp: 180, maxWait: 5 }], recipe: { yields: "Serves 4", ingredients: ["3 leeks", "500g potatoes, peeled", "1 x 400g tin tomatoes", "a pinch of salt"] } };
  const m = meal(["turkey", "roasties", pie, "gravy"], { guests: 8, shop: { ticked: { goose_fat_or_oil: true }, own: { a: { id: "a", name: "Foil", order: 1 } } } });
  const rows = shoppingList(m), row = (n) => rows.find((r) => r.name === n);
  assert.deepEqual([row("turkey").amount, row("leeks").amount, row("1 x 400g tin tomatoes").amount], ["4 kg", "6", ""]);
  assert.deepEqual([row("potatoes").amount, row("potatoes").dishes], ["3 kg", ["Roast potatoes", "Leek pie"]]);        // 8 x 250 g and 2 x 500 g
  assert.deepEqual([row("goose fat or oil").ticked, row("Foil").own], [true, true]);
  assert.ok(!shoppingText(m).includes("goose fat") && shoppingText(m).includes("3 kg potatoes"));
  assert.ok(nimblistItems(m).every((x) => x.name.length <= 200) && nimblistItems(m).some((x) => x.name === "potatoes" && x.quantity === "3 kg"));
  assert.ok(rows.every((r) => /^[A-Za-z0-9_-]{1,64}$/.test(r.key)), "keys can be paths");
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
  // different units aren't added up
  const two = meal([{ ...pie, id: "a1", recipe: { yields: "8", ingredients: ["2 onions"] } }, { ...pie, id: "a2", stages: [{ ...pie.stages[0], id: "y" }], recipe: { yields: "8", ingredients: ["100g onions"] } }], { guests: 8 });
  assert.equal(shoppingList(two).length, 2);
});

test("who can't eat what: gaps are found, and nothing is called safe", () => {
  const diets = { a: { id: "a", name: "Ann", need: "vegetarian", order: 1 }, b: { id: "b", name: "Ben", need: "nuts", order: 2 } };
  const m = meal(["turkey", "gravy", "roasties", "table"], { diets });
  const [ann, ben] = dietReport(m);
  assert.deepEqual(ann.warnings, ["There's no main for Ann.", "There's no gravy for Ann: Gravy contains meat."]);
  assert.deepEqual([ann.can.map((d) => d.name), ann.of, ben.warnings], [["Roast potatoes"], 3, []]);
  m.dishes.z = { id: "z", name: "Mystery bake", main: true, stages: [] };
  assert.match(dietReport(m)[0].warnings[0], /may be no main for Ann: say what's in Mystery bake/);
  assert.match(dietLine(dietReport(m)[0]), /^Ann is vegetarian: 1 of 4 dishes have nothing listed that rules them out, and 1 isn't known\.$/);
  const nut = dishFrom(lib("nutroast"), m);
  assert.match(careWith(m, nut), /^Contains nuts, which Ben can't have/);
  assert.equal(careWith(m, m.dishes.z), "");
  m.dishes[nut.id] = nut;
  assert.equal(dietReport(m)[0].warnings.length, 1, "there's a main now");
  const gravy = Object.values(m.dishes).find((d) => d.name === "Gravy");
  gravy.some = ["meat"];
  assert.deepEqual(dietReport(m)[0].warnings, []);
  for (const r of dietReport(m)) assert.doesNotMatch(dietLine(r) + r.warnings.join(), /\bsafe\b|suitable/i);
  assert.deepEqual(suggestContains(["500g plain flour", "2 eggs", "butter beans", "butternut squash", "1 coconut"]), ["egg", "gluten"]);
  assert.equal(stampOf(m), stampOf({ ...m, diets: {} }), "it doesn't move the plan");
});

const PAGE = `Jump to Recipe
Leek and potato pie
A family favourite, handed down from my gran. It's brilliant in winter!
Serves 6 | Prep time: 20 mins | Total time: 1 hr 20 mins
Advertisement
Ingredients
For the filling
3 large leeks
500g potatoes
▢ 1 tsp salt
Method
Heat the oven to 200C/180C fan/gas 6.
Fry the leeks for 10 minutes.
Subscribe to our newsletter
Bake for 35-40 minutes.
Comments (12)
I cooked this for 3 hours and it was fine!`;
test("a pasted recipe is split up and read, with no help", () => {
  const r = recipeFromText(PAGE);
  assert.deepEqual([r.title, r.yields, r.minutes], ["Leek and potato pie", "Serves 6", 80]);
  assert.deepEqual(r.ingredients, ["For the filling", "3 large leeks", "500g potatoes", "1 tsp salt"]);
  const { dish } = dishFromRecipe(r, { guests: 6, dishes: {} });
  assert.deepEqual(dish.stages.map((s) => [s.name, s.min, s.uses, s.temp]), [["Prepare", 30, "", 0], ["Fry", 10, "hob", 0], ["Bake", 40, "oven", 180]]);
  assert.deepEqual([dish.recipe.id, dish.recipe.url, dish.recipe.method.length], [undefined, undefined, 3]);
  assert.equal(recipeFromText(PAGE, "Gran's pie").title, "Gran's pie");
  // no headings at all
  const bare = recipeFromText("Quick carrots\n500g carrots\n1 tbsp honey\nBoil the carrots for 10 minutes. Drain.\nRoast at 200C fan for 25 minutes.");
  assert.deepEqual([bare.title, bare.ingredients, bare.instructions.split("\n").length], ["Quick carrots", ["500g carrots", "1 tbsp honey"], 2]);
  // a numbered method, and only a method
  const steps = recipeFromText("1. Fry the onion for 5 minutes.\n2. Simmer for 20 minutes.", "Soup");
  assert.deepEqual([steps.ingredients, dishFromRecipe(steps, { guests: 4, dishes: {} }).dish.stages.slice(1).map((s) => s.min)], [[], [5, 20]]);
  assert.equal(dishFromRecipe(recipeFromText("   "), { guests: 4, dishes: {} }).dish.stages.length, 1);
});

test("the calendar file: early jobs, the first of the day and dinner, whatever they're called", () => {
  const m = meal(["redcabbage", "carrots"]);
  const [cab, car] = Object.values(m.dishes);
  cab.stages[0].ahead = "eve"; cab.stages[1].ahead = "eve";
  cab.name = 'Cabbage, "red"; with apple and a very long name indeed that goes on past the end of the line é';
  m.schedule = plan(m);
  const now = toMin("2026-12-22T09:00"), text = icsFor(m, "m1", now);
  assert.ok(text.startsWith("BEGIN:VCALENDAR\r\n") && text.endsWith("END:VCALENDAR\r\n"));
  assert.ok(text.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75));
  const whole = text.replace(/\r\n /g, "");
  assert.equal(whole.match(/BEGIN:VEVENT/g).length, 4);                     // dinner, two on the eve, and the first of the day
  assert.ok(whole.includes(String.raw`SUMMARY:Cabbage\, "red"\; with apple`), whole);
  assert.ok(whole.includes("DTSTART:20261225T140000Z") && whole.includes(`UID:${cab.stages[0].id}-m1@dinnertime`));
  assert.ok(icsFor(m, "m1", now, "all").includes(car.stages[0].id));
  const seq = (t) => Number(/SEQUENCE:(\d+)/.exec(icsFor(m, "m1", t))[1]);
  assert.ok(seq(now + 1) > seq(now));
});

test("what would help is tried, does what it says, and never touches the meat", () => {
  const m = meal(["turkey", "roasties", "parsnips", "pigs", "stuffing", "sprouts", "carrots", "redcabbage", "gravy", "breadsauce", "cranberry", "xmaspud"], { guests: 8 });
  assert.ok(m.schedule.issues.length);
  const list = remedies(m);
  assert.ok(list.length, "something helps");
  for (const x of list) {
    const after = applyOps(m, x.ops), p = plan(after, { rounds: 200 });
    assert.equal(p.issues.length, x.after, x.text);
    assert.ok(x.after < x.before || p.issues.length <= m.schedule.issues.length);
  }
  const before = new Map(Object.values(m.dishes).flatMap((d) => d.stages.map((s) => [s.id, s])));
  for (const x of candidates(m)) for (const d of Object.values(applyOps(m, x.ops).dishes)) for (const s of d.stages) {
    const was = before.get(s.id);
    assert.ok(s.min >= was.min && s.maxWait === was.maxWait, `${x.text} changes ${s.name}`);
    if (was.check) assert.deepEqual(s, was, `${x.text} touches ${d.name}`);
  }
});

test("more people take more room in the air fryer too", () => {
  const m = meal(["parsnips"]);
  const [row] = resize(m, 14);
  const st = row.stages.find((s) => s.alt);
  assert.deepEqual([st.space, st.alt.space], [2, 3]);
  assert.match(row.text, /air fryer 1 → 3 drawers/);
  const d = Object.values(m.dishes)[0];
  d.stages[1].alt.min = 26;
  assert.deepEqual(resize(m, 14)[0].stages[1].alt, d.stages[1].alt, "the cook's own is left");
});

test("a file has everything a meal remembers, and nothing in it can break the page", () => {
  const m = meal(["turkey"], { early: { s1: { s: 5, e: 9 } }, quiet: true, shop: { ticked: { foil: true }, own: { a: { id: "a", name: "Foil" } } }, cooked: { target: 5, served: 6, stages: { s1: { dish: "T", name: "Roast", min: 5, s: 1, e: 7, ps: 1, pe: 6 } } } });
  const got = unbundle(bundle({ m1: m, k: { ...m, kind: "kitchen", name: "K" }, l: { kind: "library", dishes: m.dishes } }));
  const [x] = got.meals;
  assert.deepEqual([x.early.s1.e, x.quiet, x.shop.own.a.name, x.shop.ticked, x.cooked.stages.s1.e], [9, true, "Foil", { foil: true }, 7]);
  assert.deepEqual(Object.values(x.dishes)[0].stages.map((s) => [s.name, s.min]), Object.values(m.dishes)[0].stages.map((s) => [s.name, s.min]));
  assert.deepEqual([got.meals.length, got.dishes.length, Object.keys(got.kitchen.resources)], [1, 1, ["oven", "hob"]]);
  assert.equal(plan(x).serve, m.schedule.serve);
  const bad = unbundle(bundle({ m: { kind: "meal", serveAt: "2026-12-25T14:00", name: { x: 1 }, resources: { a: { id: "a", kind: "constructor", capacity: "x" }, b: { id: "../b", kind: "oven" } },
    dishes: { d: { id: "d", name: 5, stages: [{ uses: "toString", min: "NaN", alt: { uses: "constructor" }, check: "x", how: "no" }], recipe: { url: "javascript:alert(1)", ingredients: "x" } } } } })).meals[0];
  assert.deepEqual([bad.resources.a.kind, bad.resources.b, bad.name], ["other", undefined, "Dinner"]);
  const st = bad.dishes.d.stages[0];
  assert.deepEqual([st.uses, st.min, st.alt, st.check, bad.dishes.d.recipe.url], ["", 1, undefined, undefined, undefined]);
  assert.ok(plan(bad).items[st.id]);
  for (const no of ["", "{}", "[]", '{"dinnertime":1}', '{"dinnertime":1,"docs":3}']) assert.equal(unbundle(no), null, no);
});
