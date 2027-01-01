/* Planning: the kitchen's people and times, jobs done ahead, undo, and a different number of people. */
import { test, expect, act, tab, newMeal, addDish, seed, stage, oven, dishes, doc } from "./helpers.js";

const clock = (t) => new Date(t * 60000).toLocaleString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", day: "numeric" });
const items = async (page) => (await doc(page)).schedule.items;

test("dishing up, busy times and cooks are set in the kitchen and shown in the plan", async ({ page }) => {
  await seed(page, { dishUp: undefined, dishes: dishes(["s", "Sprouts", [stage("s1", "Trim", 20, { hands: true, maxWait: 600 }), stage("s2", "Fry", 10, { hands: true, uses: "hob", space: 1, maxWait: 10 })]], ["b", "Beans", [stage("b1", "Trim", 20, { hands: true, maxWait: 600 })]]) }, "kitchen");
  await expect(page.locator('[data-meal="dishUp"]')).toHaveValue("10");
  await act(page, "add-busy").click();
  await page.locator('[data-busy][data-f="name"]').fill("Church");
  await page.locator('[data-busy][data-f="from"]').fill("12:00");
  await page.locator('[data-busy][data-f="to"]').fill("13:40");
  await page.locator("h1").click();
  await expect.poll(async () => Object.values((await doc(page)).busy)[0]).toMatchObject({ name: "Church", from: "12:00", to: "13:40" });
  const { s1, b1 } = await items(page);
  expect([clock(Math.max(s1.e, b1.e)), clock(Math.min(s1.e, b1.e))]).toEqual(["25, 11:55", "25, 11:30"]);
  await tab(page, "Plan");
  await expect(page.locator(".runsheet")).toContainText("Church, until 13:40");
  await expect(page.locator(".runsheet")).toContainText("Dish up");
  await page.getByRole("button", { name: "By equipment" }).click();
  await expect(page.locator(".gbusy")).toHaveText("Church");
  await expect(page.locator(".gantt")).toContainText("You");

  await tab(page, "Kitchen");
  await page.locator('[data-meal="cooks"]').fill("2");
  await page.locator("h1").click();
  await page.locator('[data-cook="1"]').fill("Sam");
  await page.locator('[data-cook="2"]').fill("Alex <3");
  await page.locator("h1").click();
  await page.locator('[data-busy][data-f="who"]').selectOption({ label: "Sam" });
  await tab(page, "Dishes");
  await page.locator(".dish", { hasText: "Beans" }).click();
  await page.locator(".needs summary").first().click();
  await page.locator('[data-f="who"]').selectOption({ label: "Alex <3" });
  await expect(page.locator(".needs summary").first()).toContainText("Hands-on, Alex <3");
  await act(page, "save-dish").click();
  await expect.poll(async () => (await items(page)).b1.cook).toBe(2);
  await tab(page, "Plan");
  await expect(page.locator(".gantt")).toContainText("Alex <3");
  await expect(page.locator(".runsheet")).toContainText("Sam: Church");
  for (const t of ["Dishes", "Kitchen", "Plan", "Cook"]) {
    await tab(page, t);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), t).toBeLessThanOrEqual(0);
  }
});

test("jobs that keep can be moved to the evening before", async ({ page }) => {
  await newMeal(page, { name: "Christmas", starter: true });
  await tab(page, "Plan");
  await act(page, "ahead").click();
  await page.locator("#sheet .check", { hasText: "Pigs in blankets: Wrap" }).click();
  await page.locator("#sheet .check", { hasText: "Simmer gently" }).click();
  await act(page, "go-ahead").click();
  const eve = page.locator(".runsheet li.day").first();
  await expect(eve).toContainText("24 December");
  const m = await doc(page);
  const wrap = Object.values(m.dishes).find((d) => d.name === "Pigs in blankets").stages[0];
  expect(clock(m.schedule.items[wrap.id].s)).toMatch(/^24, /);
  await tab(page, "Dishes");
  const pigs = page.locator(".dish", { hasText: "Pigs in blankets" });
  await expect(pigs).toContainText("the evening before");
  await pigs.click();
  await page.locator(".needs summary").first().click();
  await page.locator('[data-s="0"][data-f="ahead"]').selectOption({ label: "At a set time" });
  await page.locator('[data-s="0"][data-f="aheadAt"]').fill("09:20");
  await act(page, "save-dish").click();
  await expect.poll(async () => clock((await items(page))[wrap.id].s)).toBe("25, 09:20");
});

test("the only dish can be removed while cooking, and every tab still opens", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-25T13:00") });
  const id = await seed(page, { live: { startedAt: Math.floor(Date.parse("2026-12-25T13:00") / 60000), stages: {} }, dishes: dishes(["g", "Gravy", [stage("g1", "Make", 15, { uses: "hob", space: 1 })]]) });
  await page.locator(".dish", { hasText: "Gravy" }).click();
  await act(page, "del-dish").click();
  await page.getByRole("button", { name: "Use these times" }).click();
  await expect(page.locator(".dish")).toHaveCount(0);
  await tab(page, "Plan");
  await expect(page.getByText("Add some dishes and the plan appears here.")).toBeVisible();
  for (const name of ["Kitchen", "Cook", "Dishes"]) {
    await tab(page, name);
    await expect(page.getByRole("navigation").getByRole("link", { name })).toHaveAttribute("aria-current", "page");
  }
  await page.goto(`/#/m/${id}/display`);
  await expect(page.locator("main.display")).toBeVisible();
});

test("removing a dish or equipment can be undone, links and all", async ({ page }) => {
  await seed(page, { resources: { oven: { id: "oven", name: "Main oven", kind: "oven", capacity: 3, fan: true, preheat: 15, order: 1 }, top: { id: "top", name: "Top oven", kind: "oven", capacity: 1, fan: true, preheat: 15, order: 2 }, hob: { id: "hob", name: "Hob", kind: "hob", capacity: 4, order: 3 } },
    dishes: dishes(["r", "Beef", [oven("r1", "Roast", 60, 160)]], ["g", "Gravy", [stage("g1", "Make", 15, { uses: "hob", space: 1, after: "r1" })]], ["p", "Pie", [stage("p1", "Bake", 30, { uses: "res:top", space: 1, temp: 180 })]]) });
  await expect.poll(async () => (await doc(page)).schedule?.items.g1?.s).toBeTruthy();
  const before = await doc(page);
  await page.locator(".dish", { hasText: "Beef" }).click();
  await act(page, "del-dish").click();
  await expect(page.locator(".dish")).toHaveCount(2);
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".dish")).toHaveCount(3);
  let m = await doc(page);
  expect(m.dishes).toEqual(before.dishes);
  expect(m.schedule.items.g1.s).toBeGreaterThanOrEqual(m.schedule.items.r1.e);
  await tab(page, "Kitchen");
  await page.getByRole("button", { name: "Remove Top oven" }).click();
  await expect(page.locator(".res")).toHaveCount(2);
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".res")).toHaveCount(3);
  m = await doc(page);
  expect(m.resources).toEqual(before.resources);
  expect(m.schedule.items.p1.res).toBe("top");
});

test("more people: the dishes that depend on it are offered, and changed only if accepted", async ({ page }) => {
  await newMeal(page, { name: "Growing" });
  await page.locator(".headline").click();
  await page.fill("[name=guests]", "6");
  await act(page, "save-meal").click();
  await addDish(page, "roast potato", "Roast potatoes");
  await addDish(page, "peas", "Peas");
  const roast = async () => Object.values((await doc(page)).dishes).find((d) => d.name === "Roast potatoes").stages.at(-1).space;
  const people = async (n) => { await page.locator(".headline").click(); await page.fill("[name=guests]", n); await act(page, "save-meal").click(); };
  expect(await roast()).toBe(1);
  await people("12");
  await expect(page.locator("#sheet")).toContainText("roast 1 → 2 shelves");
  await expect(page.locator("#sheet")).toContainText("boil 12 → 16 min");         // a bigger pan
  await page.getByRole("button", { name: "Leave them" }).click();
  expect([await roast(), (await doc(page)).guests]).toEqual([1, 12]);
  await people("6");
  await expect(page.locator("#sheet")).toBeHidden();
  await people("12");
  await act(page, "resize").click();
  await expect.poll(roast).toBe(2);
});

test("a meal can be as soon as possible: it moves with the time until it's started, or given one", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-20T17:00:00Z") });
  await page.goto("/");
  await act(page, "new-meal").click();
  await page.fill("[name=name]", "Tea");
  await page.getByLabel("As soon as possible").check();
  await expect(page.getByLabel("Serve at")).toBeDisabled();
  await page.locator("[name=starter]").setChecked(false);
  await act(page, "create-meal").click();
  await expect(page.locator(".headline")).toContainText("ASAP");
  await addDish(page, "roast pot", "Roast potatoes");
  await expect(page.locator(".headline")).toContainText("Serving, if you start now");
  const time = async () => (await doc(page)).serveAt;
  const first = await time();
  expect(first > "2026-12-20T18:00" && first < "2026-12-20T19:30").toBe(true);
  await expect(page.locator(".headline .time")).toHaveText(first.slice(11));

  // left alone for a while, it's later
  await page.clock.runFor(20 * 60000);
  await expect.poll(async () => (new Date(await time()) - new Date(first)) / 60000).toBeGreaterThanOrEqual(14);
  await tab(page, "Plan");
  await expect(page.locator(".hero")).toContainText("Serving, if you start now");
  await expect(page.locator("main")).not.toContainText("job was due");
  await page.goto("/#/");
  await expect(page.locator(".card.meal")).toContainText("as soon as possible");
  await page.locator(".card.meal").click();

  // given a time, it keeps it
  await act(page, "edit-meal").click();
  await page.getByLabel("As soon as possible").uncheck();
  await page.fill("[name=serveAt]", "2026-12-20T21:00");
  await act(page, "save-meal").click();
  await expect(page.locator(".headline .time")).toHaveText("21:00");
  expect((await doc(page)).asap).toBeUndefined();

  // and back: started, it has a time that stays put
  await act(page, "edit-meal").click();
  await page.getByLabel("As soon as possible").check();
  await act(page, "save-meal").click();
  await expect(page.locator(".headline")).toContainText("Serving, if you start now");
  await tab(page, "Cook");
  await act(page, "start-cooking").click();
  await expect(page.locator(".cookhead")).toContainText("Serving");
  const m = await doc(page), set = m.serveAt;
  expect(m.asap).toBeUndefined();
  await expect(page.locator(".behind")).toHaveCount(0);
  await page.clock.runFor(8 * 60000);
  expect(await time()).toBe(set);

  // while cooking, it's one of the ways to move dinner, and shown first
  await act(page, "shift").click();
  await act(page, "soonest").click();
  await expect(page.locator("#sheet")).toContainText("Adjust the plan");
  await act(page, "accept-plan").click();
  await expect.poll(time).not.toBe(set);
});
