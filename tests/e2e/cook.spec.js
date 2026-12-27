/* Cooking: alarms, timers, checks, who does what, and what's kept afterwards. */
import { test, expect, act, tab, seed, stage, oven, dishes, doc, op, synced } from "./helpers.js";

const at = (hm, sec = "00") => new Date(`2026-12-25T${hm}:${sec}Z`);
const min = (hm) => at(hm).getTime() / 60000;
const live = (o = {}) => ({ startedAt: min("08:00"), stages: {}, dials: {}, timers: {}, ...o });
const doNow = (page) => page.getByRole("region", { name: "Do now" });
const peas = () => dishes(["p", "Peas", [stage("p1", "Shell", 10, { hands: true }), stage("p2", "Boil", 10, { uses: "hob", space: 1 })]]);
const names = (list) => list.map((t) => new RegExp("^" + t));

/** Stand-ins for the parts of a phone a test can't see or press. */
const pretend = (page, permission = "default") => page.addInitScript((p) => {
  window.spoken = []; window.asked = 0; window.shared = [];
  class Say { constructor(text) { this.text = text; } }
  Object.defineProperty(window, "SpeechSynthesisUtterance", { value: Say, configurable: true });
  Object.defineProperty(window, "speechSynthesis", { value: { speak: (u) => { if (u.text) window.spoken.push(u.text); } }, configurable: true });
  Object.defineProperty(window, "Notification", { value: { permission: p, requestPermission: async () => { window.asked++; } }, configurable: true });
  Object.defineProperty(navigator, "share", { value: async (x) => { window.shared.push(x.text); }, configurable: true });
}, permission);

test("renaming things mid-cook leaves the times alone; changing the kitchen shows what moves first", async ({ page }) => {
  await page.clock.install({ time: at("13:55") });
  await seed(page, { live: live(), dishes: dishes(["p", "Parsnips", [stage("p1", "Peel", 10, { hands: true }), oven("p2", "Roast", 40, 180)]]) }, "cook");
  await act(page, "replan").click();
  await act(page, "accept-plan").click();
  const was = (await doc(page)).schedule;
  await page.clock.runFor("15:00");
  await expect(page.locator(".behind")).toContainText("Running");
  await act(page, "meal-menu").click();
  await act(page, "edit-meal").click();
  await page.fill("[name=name]", "Feast");
  await page.fill("[name=guests]", "9");
  await act(page, "save-meal").click();
  await expect(page.getByRole("heading", { name: "Feast", level: 1 })).toBeVisible();
  await tab(page, "Kitchen");
  await page.locator('[data-res="oven"][data-f="name"]').fill("Aga");
  await page.locator('[data-res="oven"][data-f="name"]').blur();
  await page.locator('[data-res="oven"][data-f="fan"]').selectOption({ label: "Conventional" });
  await expect.poll(async () => (await doc(page)).resources.oven).toMatchObject({ name: "Aga", fan: false });
  expect((await doc(page)).schedule).toEqual(was);
  expect((await doc(page)).alerts.some((a) => a.title.includes("Aga: 200°C"))).toBe(true);

  await page.locator('[data-res="oven"][data-f="capacity"]').fill("1");
  await page.locator("h1").click();
  await expect(page.locator("#sheet")).toContainText("Dinner moves");
  await page.getByRole("button", { name: "Don't change it" }).click();
  await expect(page.locator('[data-res="oven"][data-f="capacity"]')).toHaveValue("3");
  expect((await doc(page)).schedule).toEqual(was);
  await tab(page, "Cook");
  await expect(page.locator(".behind")).toBeVisible();
});

test("a change from another device: planned in, or while cooking offered", async ({ page }) => {
  await page.clock.install({ time: at("09:00") });
  const id = await seed(page, { dishes: peas() });
  await expect.poll(async () => Object.keys((await doc(page)).schedule.items).length).toBe(2);
  await op(page, id, { p: ["dishes", "g"], v: dishes(["g", "Gravy", [stage("g1", "Stir", 15, { hands: true })]]).g });
  await expect.poll(async () => Object.keys((await doc(page)).schedule.items), { timeout: 15_000 }).toContain("g1");

  await tab(page, "Cook");
  await act(page, "start-cooking").click();
  await synced(page);
  const was = (await doc(page)).schedule;
  await op(page, id, { p: ["dishes", "p", "stages"], v: [stage("p1", "Shell", 25, { hands: true }), stage("p2", "Boil", 10, { uses: "hob", space: 1, note: "Salt it" })] });
  await expect(page.locator(".behind")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".behind")).toContainText("doesn't include a recent change");
  const m = await doc(page);
  expect(m.schedule).toEqual(was);
  expect(m.alerts.some((a) => a.body.includes("Salt it"))).toBe(true);
  await act(page, "replan").click();
  await act(page, "accept-plan").click();
  await expect(page.locator(".behind")).toHaveCount(0);
});

test("the status line says where things are, with no server", async ({ page, context }) => {
  await page.clock.install({ time: at("13:00") });
  await seed(page, { live: live(), dishes: peas() }, "cook");
  await context.setOffline(true);
  const status = page.locator(".status");
  await expect(status).toHaveText("On time for 14:00. Next is Peas: Shell at 13:35, so you have 35 min free.");
  await page.clock.runFor("35:01");
  await expect(status).toHaveText("On time for 14:00. To do now: Peas: Shell.");
  await page.clock.runFor("10:00");
  await expect(status).toContainText("Running 10 min behind for 14:00.");
  await act(page, "done").first().click();
  await act(page, "start").first().click();
  await expect(status).toContainText("Peas: Boil finishes at 13:55.");
  await act(page, "done").first().click();
  await expect(status).toHaveText("Everything's done.");
});

test("a new plan opens with what matters, still lists every time, and can be passed on", async ({ page }) => {
  await pretend(page);
  await page.clock.install({ time: at("13:57") });
  await seed(page, { live: live({ stages: { p1: { s: min("13:35") } } }), dishes: peas() }, "cook");
  await act(page, "replan").click();
  await expect(page.locator(".summary")).toHaveText(/^Dinner moves \d+ min later, to 14:0\d because Peas is still on "Shell"\./);
  await expect(page.locator("#sheet .next li")).toHaveCount(1);
  await expect(page.locator("#sheet .next li")).toContainText("Boil");
  await act(page, "accept-plan").click();
  await page.locator("#toast").getByRole("button", { name: "Tell everyone" }).click();
  expect(await page.evaluate(() => window.shared)).toEqual([expect.stringMatching(/^Dinner is now at 14:0\d$/)]);
});

test("alerts are read out once, and not when muted", async ({ page }) => {
  await pretend(page);
  await page.clock.install({ time: at("13:30") });
  await seed(page, { live: live(), nag: 5, dishes: dishes(["r", "Rolls", [oven("r1", "Bake", 15, 180)]]) }, "cook");
  await act(page, "speak").click();
  await page.evaluate(() => { window.spoken.length = 0; });
  await page.clock.runFor("00:05");
  await page.clock.runFor("03:00");
  const said = () => page.evaluate(() => window.spoken);
  await expect.poll(said).toEqual(["Turn on Main oven, 180 degrees"]);
  await page.clock.runFor("02:30");
  await expect.poll(said).toHaveLength(2);                                     // chased
  expect((await said())[1]).toBe("Still waiting, Turn on Main oven, 180 degrees, due 13:30");
  await page.locator(".status").click();
  await expect.poll(async () => (await said())[2]).toMatch(/^On time for 14:00/);
  await act(page, "mute").click();
  await page.clock.runFor("12:00");
  await expect(page.locator("#toast")).toContainText("Rolls: Bake");
  expect(await said()).toEqual([expect.any(String), expect.any(String), expect.stringMatching(/^On time/)]);
});

test("a second device is asked about notifications, and hears alarms from any screen", async ({ page, browser }) => {
  await page.clock.install({ time: at("13:30") });
  await seed(page, { live: live(), dishes: peas() }, "cook");
  const other = await (await browser.newContext({ timezoneId: "Europe/London" })).newPage();
  await pretend(other);
  await other.clock.install({ time: at("13:30") });
  await other.goto(page.url());
  await expect(other.locator(".status")).toContainText("On time");
  expect(await other.evaluate(() => window.asked)).toBe(0);
  await other.locator('[data-act="more-next"], [data-act="timer"]').first().click();
  expect(await other.evaluate(() => window.asked)).toBe(1);
  await other.locator('[data-act="close"]').first().click();
  await other.goto("/#/");
  await expect(other.locator('[data-act="new-meal"]')).toBeVisible();
  await other.clock.runFor("05:05");
  await expect(other.locator("#toast")).toContainText("Peas: Shell");
  await other.locator("#toast").getByRole("button", { name: "Open" }).click();
  await expect(other.locator(".status")).toBeVisible();
  await other.context().close();
});

test("a quick timer shows on every device and rings", async ({ page, browser }) => {
  await page.clock.install({ time: at("12:00") });
  await seed(page, { live: live(), dishes: peas() }, "cook");
  await act(page, "timer").click();
  await page.fill("#timer-form [name=name]", "Warm <the> plates");
  await page.fill("#timer-form [name=min]", "1");
  await page.locator('footer [data-act="start-timer"]').click();
  await expect(page.locator(".run")).toContainText("Warm <the> plates");
  await synced(page);
  const m = await doc(page);
  expect(m.alerts.find((a) => a.id.startsWith("timer-")).title).toBe("Warm <the> plates: time is up");
  const other = await (await browser.newContext({ timezoneId: "Europe/London" })).newPage();
  await other.goto(page.url());
  await expect(other.locator(".run")).toContainText("Warm <the> plates");
  await other.context().close();
  await page.clock.runFor("01:02");
  await expect(page.locator("#toast")).toContainText("Warm <the> plates: time is up");
  await act(page, "del-timer").click();
  await expect(page.locator(".run")).toHaveCount(0);
});

test("a roast is asked for its temperature before it's done", async ({ page }) => {
  await page.clock.install({ time: at("12:50") });
  await seed(page, { live: live({ stages: { t1: { s: min("11:00"), res: "oven" } } }), dishes: dishes(["t", "Turkey", [oven("t1", "Roast", 100, 160, { check: { temp: 75, text: "The juices should run clear." } }), stage("t2", "Rest", 45), stage("t3", "Carve", 15, { hands: true })]]) }, "cook");
  expect((await doc(page)).alerts.find((a) => a.id === "t1-end").body).toContain("Has it reached 75°C");
  await page.locator(".run").getByRole("button", { name: "Done" }).click();
  await expect(page.locator("#sheet")).toContainText("Has it reached 75°C in the thickest part?");
  await expect(page.locator("#sheet")).toContainText("The juices should run clear.");
  await page.getByRole("button", { name: "Not yet, +10 min" }).click();
  await expect(page.locator(".run .count")).toHaveText(/^(10:00|9:5\d)$/);
  await page.locator(".run").getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Yes, it's done" }).click();
  await expect(page.locator(".run")).toContainText("Rest");
});

test("named cooks: each phone puts its own cook's jobs first", async ({ page, browser }) => {
  await page.clock.install({ time: at("13:41") });
  const prep = (id, name, who) => [id, name, [stage(id + "1", "Chop", 20, { hands: true, who })]];
  await seed(page, { live: live(), cooks: 2, names: { 1: "Sam", 2: "Alex" }, dishes: dishes(prep("a", "Leeks", "1"), prep("b", "Beans", "2")) }, "cook");
  const other = await (await browser.newContext({ timezoneId: "Europe/London" })).newPage();
  await other.clock.install({ time: at("13:41") });
  await other.goto(page.url());
  for (const [p, name, order] of [[page, "Sam", ["Leeks", "Beans"]], [other, "Alex", ["Beans", "Leeks"]]]) {
    await p.getByRole("group", { name: "Whose phone is this?" }).getByRole("button", { name }).click();
    await expect(doNow(p).locator(".do .what b")).toHaveText(names(order));
    await expect(doNow(p)).toContainText("For the others");
  }
  await expect(doNow(page).locator(".do").first()).toContainText("Sam");
  // only Sam's phone rings for Sam's job
  await op(page, page.url().split("/").at(-2), { p: ["dishes", "c"], v: { id: "c", name: "Mash", order: 9, readyBefore: -30, stages: [stage("c1", "Beat", 20, { hands: true, who: "1" })] } });
  await expect(page.locator(".behind")).toContainText("Mash isn't in the plan yet", { timeout: 15_000 });
  await act(page, "replan").click();
  await act(page, "accept-plan").click();
  await synced(page);
  await expect.poll(async () => (await doc(other)).schedule.items.c1?.cook, { timeout: 15_000 }).toBe(1);
  for (const p of [page, other]) await p.evaluate(() => { document.querySelector("#toast").textContent = ""; });
  await page.clock.runFor("30:00");
  await other.clock.runFor("30:00");
  expect(await page.evaluate(() => localStorage.getItem("dt:rung"))).toContain("c1-start");
  expect(await other.evaluate(() => localStorage.getItem("dt:rung"))).not.toContain("c1-start");
  await other.context().close();
});

test("afterwards: how it went, what to change, and notes that carry over", async ({ page }) => {
  await page.clock.install({ time: at("13:00") });
  await seed(page, { dishUp: 5, dishes: dishes(["p", "Potatoes", [oven("p1", "Roast", 55, 200)]]) }, "cook");
  await act(page, "start-cooking").click();
  await page.locator(".next, .do").getByRole("button", { name: "Start" }).first().click();
  await page.clock.runFor("55:00");
  await act(page, "ext").click();
  await act(page, "ext").click();
  await act(page, "ext").click();
  await page.clock.runFor("15:00");
  await page.locator(".run").getByRole("button", { name: "Done" }).click();
  await page.clock.runFor("05:00");
  await act(page, "served").click();
  for (const b of await doNow(page).getByRole("button", { name: "Done" }).all()) await b.click();
  await page.getByRole("button", { name: "Finish" }).click();
  const after = page.locator(".after");
  await expect(after).toContainText("Served at 14:15, 15 min later than planned");
  await expect(after).toContainText("Potatoes: Roast took 1 h 10 min, not 55 min.");
  expect((await doc(page)).alerts.map((a) => a.id)).toEqual(["leftovers"]);
  await act(page, "save-took").click();
  await expect(after).toContainText("Saved");
  expect(await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("dt:doc:my-dishes")).doc.dishes).find((d) => d.name === "Potatoes").stages[0].min)).toBe(70);
  await page.locator('[data-meal="notes"]').fill("Order <less>");
  await page.locator("h1").click();
  await page.clock.runFor("01:30:01");
  await expect(page.locator("#toast")).toContainText("leftovers");
  await act(page, "copy-meal").click();
  await act(page, "make-copy").click();
  await expect(page.locator(".aside")).toContainText("Order <less>");
  expect(await doc(page)).toMatchObject({ cooked: null, live: null, notes: "" });
});

test("started late, the last thing in a dish says so until the plan's adjusted; its oven isn't rung off meanwhile", async ({ page }) => {
  await page.clock.install({ time: at("13:25") });
  await seed(page, { dishUp: 10, live: live({ dials: { oven: { t: 200, at: min("12:30") } } }), dishes: dishes(["s", "Potatoes", [oven("s1", "Roast", 55, 200)]]) }, "cook");
  await act(page, "start").first().click();
  await expect(page.locator(".behind")).toContainText("Running 30 min behind");
  await act(page, "replan").click();
  await expect(page.locator(".summary")).toHaveText(/^Dinner moves 3[01] min later, to 14:3[01] because Potatoes is still on "Roast"\.$/);      // whole minutes, rounded up
  await act(page, "accept-plan").click();
  await expect(page.locator(".behind")).toHaveCount(0);

  await act(page, "timer").click();
  await page.locator('[data-act="start-timer"][data-id="15"]').click();
  await page.clock.fastForward("56:30");
  const rung = () => page.evaluate(() => JSON.parse(localStorage.getItem("dt:rung") || "[]").filter((x) => x.includes("-off-")).length);
  await expect(page.locator(".status")).toContainText("time is up");
  for (let k = 0; k < 2; k++) { await act(page, "ext-timer").click(); await page.clock.runFor(3000); }
  expect(await rung()).toBe(0);
  await expect(doNow(page)).not.toContainText("off");
  await page.locator('.run [data-act="done"]').click();
  await page.clock.runFor(3000);
  await expect(doNow(page)).toContainText("Turn Main oven off");
  expect(await rung()).toBe(1);
});

test("putting back a dish mid-cook shows what moves before it does", async ({ page }) => {
  await page.clock.install({ time: at("13:20") });
  await seed(page, { live: live(), dishes: dishes(["s", "Soup", [stage("s1", "Chop", 20, { hands: true, maxWait: 5 })]], ["p", "Parsnips", [stage("p1", "Peel", 30, { hands: true, maxWait: 5 })]]) }, "dishes");
  await page.locator(".dish", { hasText: "Parsnips" }).click();
  await act(page, "del-dish").click();
  await act(page, "accept-plan").click();
  const was = (await doc(page)).schedule;
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".summary")).toContainText("Dinner moves");
  expect((await doc(page)).schedule).toEqual(was);
  await act(page, "accept-plan").click();
  await expect(page.locator(".dish")).toHaveCount(2);
});
